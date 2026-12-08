// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PayeeBondRegistry} from "./PayeeBondRegistry.sol";
import {LamportLib} from "./LamportLib.sol";

/// Per-user vault. Owner signs EIP-712 intents; anyone may submit them.
/// Payments to bonded payees within capacity settle instantly; the rest wait in a recall window
/// inside this vault (the escrow). A Lamport guardian can cancel everything and freeze, never move funds.
/// Unfreezing needs owner AND guardian. `rescue` (owner only) can only ever pay `recoveryAddress`.
contract HoldfastVault is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Pay {
        address to;
        uint256 amount;
        uint256 nonce;
        uint256 deadline;
    }

    struct Settings {
        uint256 instantCap;
        uint256 recallWindow;
        bytes32 guardianPkHash;
        address recoveryAddress;
        uint256 nonce;
        uint256 deadline;
    }

    enum Status {
        None,
        Held,
        Released,
        Cancelled
    }

    struct Pending {
        address to;
        uint256 amount;
        uint256 releaseAt;
        Status status;
        uint256 epoch;
    }

    struct PendingSettings {
        uint256 instantCap;
        uint256 recallWindow;
        bytes32 guardianPkHash;
        address recoveryAddress;
        uint256 eta; // 0 = none
        uint256 epoch;
    }

    bytes32 public constant PAY_TYPEHASH = keccak256("Pay(address to,uint256 amount,uint256 nonce,uint256 deadline)");
    bytes32 public constant RECALL_TYPEHASH = keccak256("Recall(uint256 id,uint256 nonce)");
    bytes32 public constant SETTINGS_TYPEHASH = keccak256(
        "Settings(uint256 instantCap,uint256 recallWindow,bytes32 guardianPkHash,address recoveryAddress,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant UNFREEZE_TYPEHASH = keccak256("Unfreeze(uint256 nonce,uint256 deadline)");
    bytes32 public constant RESCUE_TYPEHASH = keccak256("Rescue(uint256 nonce,uint256 deadline)");
    uint256 public constant PERIOD = 30 days;
    uint256 public constant MAX_WINDOW = 90 days; // unbounded windows overflow releaseAt/eta and brick the vault

    address public immutable owner;
    IERC20 public immutable token;
    PayeeBondRegistry public immutable registry;

    uint256 public instantCap;
    uint256 public recallWindow;
    bytes32 public guardianPkHash;
    address public recoveryAddress;
    uint256 public guardianNonce;
    uint256 public cancelEpoch; // bumping it cancels every pending payment and settings change in O(1)
    bool public frozen;

    uint256 public spentPeriod;
    uint256 public spentInPeriod;
    uint256 public held; // total reserved by live Held payments
    uint256 public nextId = 1;
    mapping(uint256 => Pending) internal _pending;
    mapping(uint256 => uint256[]) internal _activeIds; // epoch => live ids
    mapping(uint256 => uint256) internal _activeIndex; // id => index + 1
    mapping(uint256 => bool) public nonceUsed;
    PendingSettings internal _pendingSettings;

    event Deposited(address indexed from, uint256 amount);
    event PaidInstant(address indexed to, uint256 amount);
    event Held(uint256 indexed id, address indexed to, uint256 amount, uint256 releaseAt);
    event Released(uint256 indexed id, address indexed to, uint256 amount);
    event Recalled(uint256 indexed id);
    event SettingsApplied(uint256 instantCap, uint256 recallWindow, bytes32 guardianPkHash, address recoveryAddress);
    event SettingsQueued(
        uint256 instantCap, uint256 recallWindow, bytes32 guardianPkHash, address recoveryAddress, uint256 eta
    );
    event GuardianCancelAll(uint256 cancelEpoch);
    event Unfrozen();
    event Rescued(address indexed to, uint256 amount);

    error Frozen();
    error BadSignature();
    error NonceUsed();
    error Expired();
    error NotHeld();
    error TooEarly();
    error BadGuardianSig();
    error NoGuardian();
    error Insufficient();
    error BadParams();
    error NotFrozen();

    constructor(
        address owner_,
        IERC20 token_,
        PayeeBondRegistry registry_,
        uint256 instantCap_,
        uint256 recallWindow_,
        bytes32 guardianPkHash_,
        address recoveryAddress_
    ) EIP712("Holdfast", "1") {
        if (recoveryAddress_ == address(0) || recallWindow_ > MAX_WINDOW) revert BadParams();
        owner = owner_;
        token = token_;
        registry = registry_;
        instantCap = instantCap_;
        recallWindow = recallWindow_;
        guardianPkHash = guardianPkHash_;
        recoveryAddress = recoveryAddress_;
    }

    function deposit(uint256 amount) external nonReentrant {
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(msg.sender, amount);
    }

    // ---- owner intents (signed, or sent directly by owner with empty sig) ----

    function execute(Pay calldata p, bytes calldata sig) external nonReentrant returns (uint256 id) {
        _auth(keccak256(abi.encode(PAY_TYPEHASH, p.to, p.amount, p.nonce, p.deadline)), p.nonce, p.deadline, sig);
        if (frozen) revert Frozen();
        if (p.to == address(0) || p.amount == 0) revert BadParams();
        if (token.balanceOf(address(this)) < held + p.amount) revert Insufficient();

        uint256 period = block.timestamp / PERIOD;
        uint256 spent = period == spentPeriod ? spentInPeriod : 0;
        if (
            spent + p.amount <= instantCap && registry.vaults(address(this))
                && registry.isInstantEligible(p.to, p.amount)
        ) {
            (spentPeriod, spentInPeriod) = (period, spent + p.amount);
            registry.recordInstant(p.to, p.amount);
            token.safeTransfer(p.to, p.amount);
            emit PaidInstant(p.to, p.amount);
            return 0;
        }

        id = nextId++;
        uint256 releaseAt = block.timestamp + recallWindow;
        _pending[id] = Pending(p.to, p.amount, releaseAt, Status.Held, cancelEpoch);
        uint256[] storage active = _activeIds[cancelEpoch];
        active.push(id);
        _activeIndex[id] = active.length;
        held += p.amount;
        emit Held(id, p.to, p.amount, releaseAt);
    }

    function recall(uint256 id, uint256 nonce, bytes calldata sig) external {
        _auth(keccak256(abi.encode(RECALL_TYPEHASH, id, nonce)), nonce, type(uint256).max, sig);
        Pending storage p = _live(id);
        p.status = Status.Cancelled;
        held -= p.amount;
        _removeActive(id);
        emit Recalled(id);
    }

    /// Tightening (lower cap, longer window, first guardian) applies now; anything else waits `recallWindow`.
    function updateSettings(Settings calldata s, bytes calldata sig) external {
        _auth(
            keccak256(
                abi.encode(
                    SETTINGS_TYPEHASH,
                    s.instantCap,
                    s.recallWindow,
                    s.guardianPkHash,
                    s.recoveryAddress,
                    s.nonce,
                    s.deadline
                )
            ),
            s.nonce,
            s.deadline,
            sig
        );
        if (frozen) revert Frozen();
        if (s.recoveryAddress == address(0) || s.recallWindow > MAX_WINDOW) revert BadParams();
        bool tightening = s.instantCap <= instantCap && s.recallWindow >= recallWindow
            && s.recoveryAddress == recoveryAddress
            && (s.guardianPkHash == guardianPkHash || (guardianPkHash == 0 && s.guardianPkHash != 0));
        if (tightening) {
            _applySettings(s.instantCap, s.recallWindow, s.guardianPkHash, s.recoveryAddress);
        } else {
            uint256 eta = block.timestamp + recallWindow;
            _pendingSettings =
                PendingSettings(s.instantCap, s.recallWindow, s.guardianPkHash, s.recoveryAddress, eta, cancelEpoch);
            emit SettingsQueued(s.instantCap, s.recallWindow, s.guardianPkHash, s.recoveryAddress, eta);
        }
    }

    /// Needs the owner's EIP-712 signature AND a guardian Lamport signature over "UNFREEZE".
    function unfreeze(
        uint256 nonce,
        uint256 deadline,
        bytes calldata ownerSig,
        bytes32[256] calldata sig,
        bytes32[256] calldata otherHalves,
        bytes32 nextPkHash
    ) external {
        _auth(keccak256(abi.encode(UNFREEZE_TYPEHASH, nonce, deadline)), nonce, deadline, ownerSig);
        if (!frozen) revert NotFrozen();
        _guardian("UNFREEZE", sig, otherHalves, nextPkHash);
        frozen = false;
        emit Unfrozen();
    }

    /// Owner can always (even frozen) sweep the full balance, but only to `recoveryAddress`.
    function rescue(uint256 nonce, uint256 deadline, bytes calldata sig) external nonReentrant {
        _auth(keccak256(abi.encode(RESCUE_TYPEHASH, nonce, deadline)), nonce, deadline, sig);
        ++cancelEpoch; // pending payments have no backing funds after the sweep
        held = 0;
        uint256 amount = token.balanceOf(address(this));
        token.safeTransfer(recoveryAddress, amount);
        emit Rescued(recoveryAddress, amount);
    }

    // ---- permissionless ----

    function release(uint256 id) external nonReentrant {
        if (frozen) revert Frozen();
        Pending storage p = _live(id);
        if (block.timestamp < p.releaseAt) revert TooEarly();
        p.status = Status.Released;
        held -= p.amount;
        _removeActive(id);
        token.safeTransfer(p.to, p.amount);
        emit Released(id, p.to, p.amount);
    }

    function executeSettings() external {
        if (frozen) revert Frozen();
        PendingSettings memory ps = _pendingSettings;
        if (ps.eta == 0 || ps.epoch != cancelEpoch) revert NotHeld();
        if (block.timestamp < ps.eta) revert TooEarly();
        delete _pendingSettings;
        _applySettings(ps.instantCap, ps.recallWindow, ps.guardianPkHash, ps.recoveryAddress);
    }

    /// Cancel-only guardian, O(1). One-time Lamport key; `nextPkHash` becomes the new key.
    function guardianCancelAll(bytes32[256] calldata sig, bytes32[256] calldata otherHalves, bytes32 nextPkHash)
        external
    {
        _guardian("CANCEL_ALL", sig, otherHalves, nextPkHash);
        ++cancelEpoch;
        held = 0;
        frozen = true;
        emit GuardianCancelAll(cancelEpoch);
    }

    // ---- views ----

    /// Status is Cancelled for any payment from a cancelled epoch.
    function pending(uint256 id) external view returns (Pending memory p) {
        p = _pending[id];
        if (p.status == Status.Held && p.epoch != cancelEpoch) p.status = Status.Cancelled;
    }

    function pendingIds() external view returns (uint256[] memory) {
        return _activeIds[cancelEpoch];
    }

    function pendingSettings() external view returns (PendingSettings memory ps) {
        ps = _pendingSettings;
        if (ps.epoch != cancelEpoch) delete ps;
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    /// tag is "CANCEL_ALL" or "UNFREEZE".
    function guardianMessage(string memory tag, bytes32 nextPkHash) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), guardianNonce, tag, nextPkHash));
    }

    // ---- internal ----

    function _guardian(string memory tag, bytes32[256] calldata sig, bytes32[256] calldata other, bytes32 nextPkHash)
        internal
    {
        if (guardianPkHash == 0) revert NoGuardian();
        if (nextPkHash == 0 || nextPkHash == guardianPkHash) revert BadParams(); // a Lamport key signs once
        if (!LamportLib.verify(guardianMessage(tag, nextPkHash), sig, other, guardianPkHash)) {
            revert BadGuardianSig();
        }
        guardianPkHash = nextPkHash;
        ++guardianNonce;
    }

    function _auth(bytes32 structHash, uint256 nonce, uint256 deadline, bytes calldata sig) internal {
        if (block.timestamp > deadline) revert Expired();
        if (nonceUsed[nonce]) revert NonceUsed();
        nonceUsed[nonce] = true;
        if (msg.sender == owner && sig.length == 0) return;
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(_hashTypedDataV4(structHash), sig);
        if (err != ECDSA.RecoverError.NoError || signer != owner) revert BadSignature();
    }

    function _live(uint256 id) internal view returns (Pending storage p) {
        p = _pending[id];
        if (p.status != Status.Held || p.epoch != cancelEpoch) revert NotHeld();
    }

    function _removeActive(uint256 id) internal {
        uint256[] storage active = _activeIds[cancelEpoch];
        uint256 idx = _activeIndex[id] - 1;
        uint256 lastId = active[active.length - 1];
        active[idx] = lastId;
        _activeIndex[lastId] = idx + 1;
        active.pop();
        delete _activeIndex[id];
    }

    function _applySettings(uint256 cap, uint256 window, bytes32 pkHash, address recovery) internal {
        (instantCap, recallWindow, guardianPkHash, recoveryAddress) = (cap, window, pkHash, recovery);
        emit SettingsApplied(cap, window, pkHash, recovery);
    }
}
