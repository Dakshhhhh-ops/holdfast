// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/// ERC-8004 Identity Registry, the two views Holdfast reads.
interface IERC8004Identity {
    function getAgentWallet(uint256 agentId) external view returns (address);
}

/// Bonded payee registry. A payee's instant inflow over a trailing window is capped by its bond.
contract PayeeBondRegistry is Ownable {
    using SafeERC20 for IERC20;

    struct Payee {
        string name;
        address addr;
        uint256 bond;
        uint64 registeredAt;
        uint64 unbondAt; // 0 = not unbonding
        bool custodial;
    }

    struct Rotation {
        address newAddr;
        uint64 eta;
    }

    struct Bucket {
        uint192 amount;
        uint64 epoch;
    }

    uint256 constant BUCKETS = 30; // bucket length = window / 30
    uint256 constant SLOTS = 31; // current bucket + 30 before it, so no 2x-bond across a bucket edge

    IERC20 public immutable token;
    address public immutable arbiter;
    uint256 public immutable rotationDelay;
    uint256 public immutable unbondLock;
    uint256 public immutable window;
    IERC8004Identity public immutable identity; // ERC-8004 registry for optional links; address(0) disables linking

    mapping(bytes32 => Payee) internal _payees; // key: normalize(name)
    mapping(address => bytes32) public idOf;
    mapping(bytes32 => Rotation) public rotations;
    mapping(bytes32 => Bucket[31]) internal _inflow;
    mapping(address => bool) public vaults;
    mapping(bytes32 => mapping(address => uint256)) public paidBy; // payee id => vault => instant total not yet refunded
    mapping(bytes32 => uint256) internal _agentPlus1; // agentId + 1, because agentId 0 exists

    event Registered(bytes32 indexed id, string name, address indexed addr, uint256 bond);
    event RotationRequested(string name, address indexed oldAddr, address indexed newAddr, uint256 eta);
    event RotationExecuted(string name, address indexed oldAddr, address indexed newAddr);
    event RotationFlagged(string name, address indexed oldAddr, address indexed newAddr);
    event UnbondRequested(address indexed payee, uint256 unbondAt);
    event Unbonded(address indexed payee, uint256 amount);
    event Slashed(address indexed payee, address indexed vault, uint256 amount);
    event CustodialSet(address indexed payee, bool custodial);
    event VaultSet(address indexed vault, bool allowed);
    event InstantRecorded(address indexed payee, uint256 amount);
    event AgentLinked(bytes32 indexed id, uint256 indexed agentId, address indexed wallet);

    error NameTaken();
    error EmptyName();
    error BadName();
    error AlreadyRegistered();
    error NotPayee();
    error NotArbiter();
    error NotVault();
    error NoRotation();
    error TooEarly();
    error BadAddress();
    error Unbonding();
    error BadAmount();
    error NotAgentWallet();

    modifier onlyArbiter() {
        if (msg.sender != arbiter) revert NotArbiter();
        _;
    }

    constructor(
        IERC20 token_,
        address arbiter_,
        uint256 rotationDelay_,
        uint256 unbondLock_,
        uint256 window_,
        IERC8004Identity identity_
    ) Ownable(msg.sender) {
        require(window_ >= BUCKETS, "window");
        require(unbondLock_ >= window_, "unbond lock"); // the bond must outlive the window its instant payments count in, or it leaves before a slash
        token = token_;
        arbiter = arbiter_;
        rotationDelay = rotationDelay_;
        unbondLock = unbondLock_;
        window = window_;
        identity = identity_;
    }

    // shortcut: ASCII-only confusables (anything else is refused); full Unicode confusables table is roadmap.
    function normalize(string memory name) public pure returns (bytes32) {
        bytes memory s = bytes(name);
        bytes memory out = new bytes(s.length);
        uint256 n;
        for (uint256 i; i < s.length; ++i) {
            bytes1 c = s[i];
            if (c == " " || c == "-" || c == "." || c == "_") continue;
            if (c >= "A" && c <= "Z") c = bytes1(uint8(c) + 32);
            if (c == "0") c = "o";
            else if (c == "1" || c == "|" || c == "i") c = "l";
            else if (c == "3") c = "e";
            else if (c == "5" || c == "$") c = "s";
            else if (c == "7") c = "t";
            else if (c == "@") c = "a";
            else if (!(c >= "a" && c <= "z") && !(c >= "2" && c <= "9")) revert BadName(); // invisible bytes, commas, non-ASCII
            if (n > 0 && ((c == "n" && out[n - 1] == "r") || (c == "v" && out[n - 1] == "v"))) {
                out[n - 1] = c == "n" ? bytes1("m") : bytes1("w"); // rn looks like m, vv like w
                continue;
            }
            out[n++] = c;
        }
        if (n == 0) revert EmptyName();
        assembly {
            mstore(out, n)
        }
        return keccak256(out);
    }

    function register(string calldata name, uint256 bond) external {
        if (bond == 0) revert BadAmount();
        if (idOf[msg.sender] != 0) revert AlreadyRegistered();
        bytes32 id = normalize(name);
        if (_payees[id].addr != address(0)) revert NameTaken();
        _payees[id] = Payee(name, msg.sender, bond, uint64(block.timestamp), 0, false);
        idOf[msg.sender] = id;
        token.safeTransferFrom(msg.sender, address(this), bond);
        emit Registered(id, name, msg.sender, bond);
    }

    // ---- capacity ----

    function instantCapacity(address payee) public view returns (uint256) {
        bytes32 id = idOf[payee];
        uint256 bond = _payees[id].bond;
        if (id == 0 || bond == 0) return 0;
        uint256 cur = block.timestamp / (window / BUCKETS);
        uint256 used;
        Bucket[31] storage b = _inflow[id];
        for (uint256 i; i < SLOTS; ++i) {
            if (cur - b[i].epoch <= BUCKETS) used += b[i].amount;
        }
        return used >= bond ? 0 : bond - used;
    }

    function isInstantEligible(address payee, uint256 amount) public view returns (bool) {
        Payee storage p = _payees[idOf[payee]];
        return p.addr == payee && p.bond > 0 && p.unbondAt == 0 && !p.custodial && amount <= instantCapacity(payee);
    }

    function recordInstant(address payee, uint256 amount) external {
        if (!vaults[msg.sender]) revert NotVault();
        bytes32 id = idOf[payee];
        if (id == 0) revert NotPayee();
        uint256 cur = block.timestamp / (window / BUCKETS);
        Bucket storage b = _inflow[id][cur % SLOTS];
        if (b.epoch != cur) (b.epoch, b.amount) = (uint64(cur), 0);
        b.amount += uint192(amount);
        paidBy[id][msg.sender] += amount;
        emit InstantRecorded(payee, amount);
    }

    // ---- rotation ----

    function requestRotation(address newAddr) external {
        bytes32 id = _idOrRevert(msg.sender);
        if (newAddr == address(0) || idOf[newAddr] != 0) revert BadAddress();
        uint256 eta = block.timestamp + rotationDelay;
        rotations[id] = Rotation(newAddr, uint64(eta));
        emit RotationRequested(_payees[id].name, msg.sender, newAddr, eta);
    }

    function executeRotation() external {
        bytes32 id = _idOrRevert(msg.sender);
        Rotation memory r = rotations[id];
        if (r.newAddr == address(0)) revert NoRotation();
        if (block.timestamp < r.eta) revert TooEarly();
        if (idOf[r.newAddr] != 0) revert BadAddress();
        delete rotations[id];
        delete idOf[msg.sender];
        idOf[r.newAddr] = id;
        _payees[id].addr = r.newAddr;
        delete _agentPlus1[id]; // the new address re-links once its ERC-8004 agentWallet points at it
        emit RotationExecuted(_payees[id].name, msg.sender, r.newAddr);
    }

    function flagRotation(address payee) external onlyArbiter {
        bytes32 id = _idOrRevert(payee);
        address newAddr = rotations[id].newAddr;
        if (newAddr == address(0)) revert NoRotation();
        delete rotations[id];
        emit RotationFlagged(_payees[id].name, payee, newAddr);
    }

    // ---- ERC-8004 link (not in the payment path: the external registry is upgradeable) ----

    /// The ERC-8004 agentWallet (the signed "pay me here" address) must be the payee's own address.
    function linkAgent(uint256 agentId) external {
        bytes32 id = _idOrRevert(msg.sender);
        if (address(identity) == address(0) || identity.getAgentWallet(agentId) != msg.sender) revert NotAgentWallet();
        _agentPlus1[id] = agentId + 1;
        emit AgentLinked(id, agentId, msg.sender);
    }

    /// linked: a link was made. live: the ERC-8004 agentWallet still equals the payee address right now.
    function agentOf(address payee) external view returns (bool linked, uint256 agentId, bool live) {
        uint256 p = _agentPlus1[idOf[payee]];
        if (p == 0) return (false, 0, false);
        agentId = p - 1;
        try identity.getAgentWallet(agentId) returns (address w) {
            live = w == payee;
        } catch {}
        return (true, agentId, live);
    }

    // ---- unbond ----

    function requestUnbond() external {
        Payee storage p = _payees[_idOrRevert(msg.sender)];
        if (p.unbondAt != 0) revert Unbonding();
        p.unbondAt = uint64(block.timestamp + unbondLock);
        emit UnbondRequested(msg.sender, p.unbondAt);
    }

    function completeUnbond() external {
        Payee storage p = _payees[_idOrRevert(msg.sender)];
        if (p.unbondAt == 0 || block.timestamp < p.unbondAt) revert TooEarly();
        uint256 amount = p.bond;
        p.bond = 0;
        token.safeTransfer(msg.sender, amount);
        emit Unbonded(msg.sender, amount);
    }

    // ---- arbiter / owner ----

    /// Refunds a vault from the payee's bond, up to what that vault paid the payee instantly. So a stolen arbiter key
    /// can only move bonds back to vaults that paid, never to an address of its choosing.
    function slash(address payee, address vault, uint256 amount) external onlyArbiter {
        bytes32 id = _idOrRevert(payee);
        Payee storage p = _payees[id];
        if (amount > p.bond || amount > paidBy[id][vault]) revert BadAmount();
        p.bond -= amount;
        paidBy[id][vault] -= amount;
        token.safeTransfer(vault, amount);
        emit Slashed(payee, vault, amount);
    }

    function setCustodial(address payee, bool custodial) external onlyArbiter {
        _payees[_idOrRevert(payee)].custodial = custodial;
        emit CustodialSet(payee, custodial);
    }

    function setVault(address vault, bool allowed) external onlyOwner {
        vaults[vault] = allowed;
        emit VaultSet(vault, allowed);
    }

    // ---- views ----

    function payeeOf(address payee) external view returns (Payee memory) {
        return _payees[idOf[payee]];
    }

    function payeeByName(string calldata name) external view returns (Payee memory) {
        return _payees[normalize(name)];
    }

    function _idOrRevert(address a) internal view returns (bytes32 id) {
        id = idOf[a];
        if (id == 0) revert NotPayee();
    }
}
