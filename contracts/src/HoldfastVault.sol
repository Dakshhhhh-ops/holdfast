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
/// A lost or broken owner key is replaced by two hash-based factors: the owner's one-time recovery secret
/// AND a guardian Lamport signature (`recoverOwner`), queued for recallWindow.
contract HoldfastVault is EIP712, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Pay {
        address to;
        uint256 amount;
        uint256 nonce;
        uint256 deadline;
    }

    /// Signed by an agent session key. invoiceHash = keccak256 of the exact invoice text the agent read.
    struct SessionPay {
        address to;
        uint256 amount;
        uint256 nonce;
        uint256 deadline;
        bytes32 invoiceHash;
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
        bool needsApproval; // agent payment to a non-instant payee: only the owner can let it out
    }

    struct Session {
        uint256 budget;
        uint256 spent;
        uint256 expiry;
        uint256 epoch;
        bool active;
        uint256 start; // usable from here: a grant waits out recallWindow so the guardian can cancel a thief's grant
        uint256 grant; // which grant this is: _sessionPayees entries from older grants don't count
    }

    struct PendingSettings {
        uint256 instantCap;
        uint256 recallWindow;
        bytes32 guardianPkHash;
        address recoveryAddress;
        uint256 eta; // 0 = none
        uint256 epoch;
    }

    struct PendingRecovery {
        address newOwner;
        uint256 eta; // 0 = none
        uint256 guardianNonce; // any later guardian action (cancel-all, unfreeze) kills it
    }

    bytes32 public constant PAY_TYPEHASH = keccak256("Pay(address to,uint256 amount,uint256 nonce,uint256 deadline)");
    bytes32 public constant RECALL_TYPEHASH = keccak256("Recall(uint256 id,uint256 nonce)");
    bytes32 public constant SETTINGS_TYPEHASH = keccak256(
        "Settings(uint256 instantCap,uint256 recallWindow,bytes32 guardianPkHash,address recoveryAddress,uint256 nonce,uint256 deadline)"
    );
    bytes32 public constant UNFREEZE_TYPEHASH = keccak256("Unfreeze(uint256 nonce,uint256 deadline)");
    bytes32 public constant RESCUE_TYPEHASH = keccak256("Rescue(uint256 nonce,uint256 deadline)");
    bytes32 public constant GRANT_SESSION_TYPEHASH =
        keccak256("GrantSession(address key,uint256 budget,uint256 expiry,address[] payees,uint256 nonce,uint256 deadline)");
    bytes32 public constant REVOKE_SESSION_TYPEHASH =
        keccak256("RevokeSession(address key,uint256 nonce,uint256 deadline)");
    bytes32 public constant SESSION_PAY_TYPEHASH =
        keccak256("SessionPay(address to,uint256 amount,uint256 nonce,uint256 deadline,bytes32 invoiceHash)");
    bytes32 public constant APPROVE_TYPEHASH = keccak256("Approve(uint256 id,uint256 nonce)");
    uint256 public constant PERIOD = 30 days;
    uint256 public constant MAX_WINDOW = 90 days; // unbounded windows overflow releaseAt/eta and brick the vault
    uint256 public constant MIN_WINDOW = 60; // a 0 window lets a stolen owner key queue and execute a settings change in one tx
    uint256 public constant MAX_SESSION_PAYEES = 16;

    address public owner; // replaced only by recoverOwner + executeRecovery
    IERC20 public immutable token;
    PayeeBondRegistry public immutable registry;

    uint256 public instantCap;
    uint256 public recallWindow;
    bytes32 public guardianPkHash;
    address public recoveryAddress;
    uint256 public guardianNonce;
    uint256 public cancelEpoch; // bumping it cancels every pending payment and settings change in O(1)
    bool public frozen;
    bytes32 public ownerRecoveryHash; // keccak256(s); s is a one-time secret from the owner's backup seed

    // Instant spend in a trailing window: ring of CAP_SLOTS buckets of PERIOD / CAP_BUCKETS each (3 days). A bucket
    // counts while it is at most CAP_BUCKETS old, so any 30-day span sees all of its spend: no 2x cap across a period edge.
    struct Spent {
        uint192 amount;
        uint64 bucket;
    }

    uint256 constant CAP_BUCKETS = 10;
    uint256 constant CAP_SLOTS = 11;
    Spent[11] internal _spent;
    uint256 public held; // total reserved by live Held payments
    uint256 public nextId = 1;
    mapping(uint256 => Pending) internal _pending;
    mapping(uint256 => uint256[]) internal _activeIds; // epoch => live ids
    mapping(uint256 => uint256) internal _activeIndex; // id => index + 1
    mapping(uint256 => bool) public nonceUsed;
    PendingSettings internal _pendingSettings;
    mapping(address => Session) internal _sessions;
    mapping(address => mapping(uint256 => bool)) public sessionNonceUsed; // per key, apart from owner nonces
    PendingRecovery internal _recovery;
    mapping(address => mapping(address => uint256)) internal _sessionPayees; // key => payee => grant that listed it
    uint256 internal _grants;
    mapping(bytes32 => bool) public invoiceSeen; // invoiceHash of every agent payment, paid or held: no bill twice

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
    event SessionGranted(address indexed key, uint256 budget, uint256 expiry);
    event SessionRevoked(address indexed key);
    event AgentPaid(address indexed key, address indexed to, uint256 amount, bytes32 invoiceHash);
    event Approved(uint256 indexed id, uint256 releaseAt);
    event AgentHeld(uint256 indexed id, address indexed key, address indexed to, uint256 amount, bytes32 invoiceHash);
    event RecoveryQueued(address indexed newOwner, uint256 eta);
    event OwnerRecovered(address indexed newOwner);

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
    error NoSession(); // never granted, or revoked
    error SessionCancelled(); // killed by guardianCancelAll or rescue
    error SessionExpired();
    error OverBudget();
    error NeedsApproval();
    error BadRecovery();
    error DuplicateInvoice();

    constructor(
        address owner_,
        IERC20 token_,
        PayeeBondRegistry registry_,
        uint256 instantCap_,
        uint256 recallWindow_,
        bytes32 guardianPkHash_,
        address recoveryAddress_,
        bytes32 ownerRecoveryHash_
    ) EIP712("Holdfast", "1") {
        if (recoveryAddress_ == address(0) || recallWindow_ < MIN_WINDOW || recallWindow_ > MAX_WINDOW) revert BadParams();
        owner = owner_;
        token = token_;
        registry = registry_;
        instantCap = instantCap_;
        recallWindow = recallWindow_;
        guardianPkHash = guardianPkHash_;
        recoveryAddress = recoveryAddress_;
        ownerRecoveryHash = ownerRecoveryHash_;
    }

    function deposit(uint256 amount) external nonReentrant {
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Deposited(msg.sender, amount);
    }

    // ---- owner intents (signed, or sent directly by owner with empty sig) ----

    function execute(Pay calldata p, bytes calldata sig) external nonReentrant returns (uint256 id) {
        _auth(keccak256(abi.encode(PAY_TYPEHASH, p.to, p.amount, p.nonce, p.deadline)), p.nonce, p.deadline, sig);
        if (_tryInstant(p.to, p.amount, true)) {
            emit PaidInstant(p.to, p.amount);
            return 0;
        }
        uint256 releaseAt = block.timestamp + recallWindow;
        id = _hold(p.to, p.amount, releaseAt, false);
        emit Held(id, p.to, p.amount, releaseAt);
    }

    // ---- agent sessions ----

    /// Owner grants `key` a budget until `expiry`. Only `payees` (least privilege, at most 16) can be paid instantly;
    /// any other payee, bonded or not, waits for the owner's approval. Granting loosens the vault, so the session only
    /// starts after recallWindow; a guardianCancelAll in that wait kills it (epoch).
    function grantSession(
        address key,
        uint256 budget,
        uint256 expiry,
        address[] calldata payees,
        uint256 nonce,
        uint256 deadline,
        bytes calldata sig
    ) external {
        _auth(
            keccak256(
                abi.encode(GRANT_SESSION_TYPEHASH, key, budget, expiry, keccak256(abi.encodePacked(payees)), nonce, deadline)
            ),
            nonce,
            deadline,
            sig
        );
        if (frozen) revert Frozen();
        if (key == address(0) || key == owner || expiry <= block.timestamp || payees.length > MAX_SESSION_PAYEES) {
            revert BadParams();
        }
        uint256 g = ++_grants;
        for (uint256 i; i < payees.length; ++i) {
            _sessionPayees[key][payees[i]] = g;
        }
        _sessions[key] = Session(budget, 0, expiry, cancelEpoch, true, block.timestamp + recallWindow, g);
        emit SessionGranted(key, budget, expiry);
    }

    function revokeSession(address key, uint256 nonce, uint256 deadline, bytes calldata sig) external {
        _auth(keccak256(abi.encode(REVOKE_SESSION_TYPEHASH, key, nonce, deadline)), nonce, deadline, sig);
        _sessions[key].active = false;
        emit SessionRevoked(key);
    }

    /// Signed by the session key. Instant lane only for the session's own payees (and as for the owner: bonded, within
    /// capacity and instantCap); otherwise held with needsApproval (never auto-releases). Held payments count against
    /// the budget too, so a hijacked agent can't flood the owner's approval queue. Each invoiceHash pays once per vault.
    function executeSession(SessionPay calldata p, bytes calldata sig) external nonReentrant returns (uint256 id) {
        if (frozen) revert Frozen();
        if (block.timestamp > p.deadline) revert Expired();
        (address key, ECDSA.RecoverError err,) = ECDSA.tryRecover(
            _hashTypedDataV4(
                keccak256(abi.encode(SESSION_PAY_TYPEHASH, p.to, p.amount, p.nonce, p.deadline, p.invoiceHash))
            ),
            sig
        );
        if (err != ECDSA.RecoverError.NoError) revert BadSignature();
        Session storage s = _sessions[key];
        if (!s.active) revert NoSession();
        if (s.epoch != cancelEpoch) revert SessionCancelled();
        if (block.timestamp > s.expiry) revert SessionExpired();
        if (block.timestamp < s.start) revert TooEarly();
        if (s.spent + p.amount > s.budget) revert OverBudget();
        if (sessionNonceUsed[key][p.nonce]) revert NonceUsed();
        sessionNonceUsed[key][p.nonce] = true;
        if (invoiceSeen[p.invoiceHash]) revert DuplicateInvoice();
        invoiceSeen[p.invoiceHash] = true;
        s.spent += p.amount;

        if (_tryInstant(p.to, p.amount, _sessionPayees[key][p.to] == s.grant)) {
            emit AgentPaid(key, p.to, p.amount, p.invoiceHash);
            return 0;
        }
        id = _hold(p.to, p.amount, 0, true);
        emit AgentHeld(id, key, p.to, p.amount, p.invoiceHash);
    }

    /// Owner approves an agent-held payment. It then waits the normal recallWindow (guardian can still cancel),
    /// so a stolen owner key can't use approve to skip the hold.
    function approve(uint256 id, uint256 nonce, bytes calldata sig) external nonReentrant {
        _auth(keccak256(abi.encode(APPROVE_TYPEHASH, id, nonce)), nonce, type(uint256).max, sig);
        if (frozen) revert Frozen();
        Pending storage p = _live(id);
        if (!p.needsApproval) revert NotHeld();
        p.needsApproval = false;
        p.releaseAt = block.timestamp + recallWindow;
        emit Approved(id, p.releaseAt);
    }

    function recall(uint256 id, uint256 nonce, bytes calldata sig) external {
        _auth(keccak256(abi.encode(RECALL_TYPEHASH, id, nonce)), nonce, type(uint256).max, sig);
        Pending storage p = _live(id);
        p.status = Status.Cancelled;
        held -= p.amount;
        _removeActive(id);
        emit Recalled(id);
    }

    /// Tightening (lower cap, longer window, first guardian) applies now and drops any queued change; anything else
    /// waits `recallWindow`.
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
        if (s.recoveryAddress == address(0) || s.recallWindow < MIN_WINDOW || s.recallWindow > MAX_WINDOW) revert BadParams();
        bool tightening = s.instantCap <= instantCap && s.recallWindow >= recallWindow
            && s.recoveryAddress == recoveryAddress
            && (s.guardianPkHash == guardianPkHash || (guardianPkHash == 0 && s.guardianPkHash != 0));
        if (tightening) {
            delete _pendingSettings; // its snapshot predates this change and would undo it (e.g. wipe a first guardian)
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
        _guardian(guardianMessage("UNFREEZE", nextPkHash), sig, otherHalves, nextPkHash);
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

    /// Owner key lost or broken (Q-Day, phishing), vault frozen. Needs the owner's recovery secret `s` AND a guardian
    /// Lamport signature over newOwner + nextRecoveryHash, so neither the guardian nor the key thief can do it alone,
    /// and someone who copies `s` from the mempool can't change newOwner. Both one-time secrets rotate now (s is public
    /// from here on). Applies after recallWindow via executeRecovery; a guardian cancel-all in the wait kills it.
    function recoverOwner(
        address newOwner,
        bytes32 s,
        bytes32 nextRecoveryHash,
        bytes32[256] calldata sig,
        bytes32[256] calldata otherHalves,
        bytes32 nextPkHash
    ) external {
        if (!frozen) revert NotFrozen();
        if (keccak256(abi.encodePacked(s)) != ownerRecoveryHash) revert BadRecovery();
        if (newOwner == address(0) || nextRecoveryHash == 0 || nextRecoveryHash == ownerRecoveryHash) revert BadParams();
        _guardian(recoveryMessage(newOwner, nextRecoveryHash, nextPkHash), sig, otherHalves, nextPkHash);
        ownerRecoveryHash = nextRecoveryHash;
        uint256 eta = block.timestamp + recallWindow;
        _recovery = PendingRecovery(newOwner, eta, guardianNonce);
        emit RecoveryQueued(newOwner, eta);
    }

    // ---- permissionless ----

    /// New owner takes over: everything the old key queued (payments, settings, sessions) dies, and the vault unfreezes.
    function executeRecovery() external {
        PendingRecovery memory r = _recovery;
        if (r.eta == 0 || r.guardianNonce != guardianNonce) revert NotHeld();
        if (block.timestamp < r.eta) revert TooEarly();
        delete _recovery;
        owner = r.newOwner;
        ++cancelEpoch;
        held = 0;
        frozen = false;
        emit OwnerRecovered(r.newOwner);
    }

    function release(uint256 id) external nonReentrant {
        if (frozen) revert Frozen();
        Pending storage p = _live(id);
        if (p.needsApproval) revert NeedsApproval();
        if (block.timestamp < p.releaseAt) revert TooEarly();
        _payOut(id, p);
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
        _guardian(guardianMessage("CANCEL_ALL", nextPkHash), sig, otherHalves, nextPkHash);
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

    /// active is false once revoked, expired, or killed by guardianCancelAll/rescue.
    function sessions(address key)
        external
        view
        returns (uint256 budget, uint256 spent, uint256 expiry, uint256 epoch, bool active, uint256 start)
    {
        Session memory s = _sessions[key];
        return (
            s.budget, s.spent, s.expiry, s.epoch, s.active && s.epoch == cancelEpoch && block.timestamp <= s.expiry, s.start
        );
    }

    /// Whether the session `key` may pay `payee` instantly (it was in the grant's payee list).
    function sessionPayee(address key, address payee) external view returns (bool) {
        return _sessions[key].grant != 0 && _sessionPayees[key][payee] == _sessions[key].grant;
    }

    function pendingIds() external view returns (uint256[] memory) {
        return _activeIds[cancelEpoch];
    }

    function pendingSettings() external view returns (PendingSettings memory ps) {
        ps = _pendingSettings;
        if (ps.epoch != cancelEpoch) delete ps;
    }

    /// newOwner is 0 when nothing is queued or a later guardian action killed it.
    function pendingRecovery() external view returns (PendingRecovery memory r) {
        r = _recovery;
        if (r.guardianNonce != guardianNonce) delete r;
    }

    function domainSeparator() external view returns (bytes32) {
        return _domainSeparatorV4();
    }

    /// tag is "CANCEL_ALL" or "UNFREEZE".
    function guardianMessage(string memory tag, bytes32 nextPkHash) public view returns (bytes32) {
        return keccak256(abi.encode(block.chainid, address(this), guardianNonce, tag, nextPkHash));
    }

    /// guardianMessage("RECOVER_OWNER", nextPkHash) extended with the new owner and the next recovery hash.
    function recoveryMessage(address newOwner, bytes32 nextRecoveryHash, bytes32 nextPkHash)
        public
        view
        returns (bytes32)
    {
        return keccak256(
            abi.encode(
                block.chainid, address(this), guardianNonce, "RECOVER_OWNER", nextPkHash, newOwner, nextRecoveryHash
            )
        );
    }

    // ---- internal ----

    function _guardian(bytes32 m, bytes32[256] calldata sig, bytes32[256] calldata other, bytes32 nextPkHash) internal {
        if (guardianPkHash == 0) revert NoGuardian();
        if (nextPkHash == 0 || nextPkHash == guardianPkHash) revert BadParams(); // a Lamport key signs once
        if (!LamportLib.verify(m, sig, other, guardianPkHash)) {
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

    /// Instant spend counted against instantCap right now (trailing 30 to 33 days).
    function instantSpent() public view returns (uint256 used) {
        uint256 cur = block.timestamp / (PERIOD / CAP_BUCKETS);
        for (uint256 i; i < CAP_SLOTS; ++i) {
            if (cur - _spent[i].bucket <= CAP_BUCKETS) used += _spent[i].amount;
        }
    }

    /// Instant lane: `allowed` (sessions: payee in its list), bonded payee within capacity and the owner's trailing 30-day
    /// instantCap (owner and sessions share it). The checks before that run either way.
    function _tryInstant(address to, uint256 amount, bool allowed) internal returns (bool) {
        if (frozen) revert Frozen();
        if (to == address(0) || amount == 0) revert BadParams();
        if (token.balanceOf(address(this)) < held + amount) revert Insufficient();
        // Cheap checks first: a payee that isn't bonded is held without reading the 11 spend buckets.
        if (!allowed || amount > instantCap || !registry.vaults(address(this)) || !registry.isInstantEligible(to, amount) || instantSpent() + amount > instantCap) {
            return false;
        }
        uint256 cur = block.timestamp / (PERIOD / CAP_BUCKETS);
        Spent storage b = _spent[cur % CAP_SLOTS];
        if (b.bucket != cur) (b.bucket, b.amount) = (uint64(cur), 0);
        b.amount += uint192(amount);
        registry.recordInstant(to, amount);
        token.safeTransfer(to, amount);
        return true;
    }

    function _hold(address to, uint256 amount, uint256 releaseAt, bool needsApproval) internal returns (uint256 id) {
        id = nextId++;
        _pending[id] = Pending(to, amount, releaseAt, Status.Held, cancelEpoch, needsApproval);
        uint256[] storage active = _activeIds[cancelEpoch];
        active.push(id);
        _activeIndex[id] = active.length;
        held += amount;
    }

    function _payOut(uint256 id, Pending storage p) internal {
        p.status = Status.Released;
        held -= p.amount;
        _removeActive(id);
        token.safeTransfer(p.to, p.amount);
        emit Released(id, p.to, p.amount);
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
