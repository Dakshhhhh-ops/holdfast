// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {StdInvariant} from "forge-std/StdInvariant.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {PayeeBondRegistry, IERC8004Identity} from "../src/PayeeBondRegistry.sol";
import {HoldfastVault} from "../src/HoldfastVault.sol";
import {HoldfastFactory} from "../src/HoldfastFactory.sol";
import {LamportKey} from "./LamportKey.sol";

/// tUSD8 that logs every transfer out of one vault, so invariants see all outflows, not only the ones the handler expects.
contract TrackedTUSD8 is MockTUSD8 {
    address public watched;
    uint256 public totalOut;
    mapping(address => uint256) public outTo;
    mapping(address => bool) internal _seen;
    address[] public dests;

    function watch(address v) external {
        require(watched == address(0), "set");
        watched = v;
    }

    function destCount() external view returns (uint256) {
        return dests.length;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (from != address(0) && from == watched) {
            if (!_seen[to]) {
                _seen[to] = true;
                dests.push(to);
            }
            outTo[to] += value;
            totalOut += value;
        }
    }
}

/// Bounded random actor: owner (direct calls, empty sig), guardian (Lamport via relayer), two agent session keys,
/// payees, and the clock. Every successful call is checked against ghost state; a breach sets a flag the invariants read.
contract VaultHandler is Test {
    uint256 constant U = 1e6;
    uint256 constant BOND_WINDOW = 30 days;

    TrackedTUSD8 public token;
    PayeeBondRegistry public registry;
    HoldfastVault public vault;
    address public owner;
    address public recovery;
    address public relayer = makeAddr("relayer"); // submits the guardian's Lamport signatures

    uint256 nonce; // owner nonces
    uint256 gIdx; // current guardian Lamport seed
    uint256 sIdx; // current owner recovery secret
    uint256 ownerCount;
    uint256 registered;
    uint256 invoiceN;

    address[] public payees; // every address an intent may name
    mapping(address => uint256) public bondOf; // 0 = not bonded
    mapping(address => bool) public isLookalike;

    struct Instant {
        uint256 ts;
        uint256 amount;
    }

    mapping(address => Instant[]) internal _instants;

    uint256 public deposits;
    uint256 public rescued;
    mapping(address => uint256) public authorized; // total of successful owner/session intents naming this payee

    // Operation sequence. Kills (guardianCancelAll, rescue, executeRecovery) bump cancelEpoch.
    uint256 seq;
    uint256 public lastCancelSeq;
    uint256 public lastKillSeq;
    uint256 public lastGuardianSeq;

    struct GP {
        address to;
        uint256 amount;
        uint256 releaseAt;
        uint256 queuedSeq;
        bool needsApproval;
        bool done;
    }

    mapping(uint256 => GP) public ghost;
    uint256[] public ids;

    struct GS {
        uint256 pk;
        address key;
        uint256 budget;
        uint256 expiry;
        uint256 start;
        uint256 grantSeq;
        uint256 spent;
        uint256 mask;
        bool revoked;
        bool granted;
    }

    GS[2] internal _s;

    struct GQ {
        uint256 eta;
        uint256 queuedSeq;
        address newOwner;
        bool queued;
    }

    GQ internal _settingsQ;
    GQ internal _recoveryQ;

    // Breaches. Each must stay false.
    bool public guardianMovedFunds;
    bool public guardianBlocked; // a valid guardian action reverted
    bool public earlyRelease;
    bool public frozenMoved;
    bool public wrongPayout;
    bool public ranAfterCancel;
    bool public ranAfterKill;
    bool public sessionBreach;
    bool public ineligibleInstant;
    bool public lookalikeRegistered;
    bool public queueBreach; // settings or recovery applied early or after being superseded

    constructor(TrackedTUSD8 token_, PayeeBondRegistry registry_, HoldfastVault vault_, address owner_, address recovery_) {
        (token, registry, vault, owner, recovery) = (token_, registry_, vault_, owner_, recovery_);
        token.approve(address(vault), type(uint256).max);
        _addPayee(makeAddr("pharmacy"), "Kestrel Pharmacy", 500 * U);
        _addPayee(makeAddr("haulage"), "Kestrel Haulage", 2000 * U);
        payees.push(makeAddr("scammer"));
        address fake = makeAddr("lookalike");
        payees.push(fake);
        isLookalike[fake] = true;
        for (uint256 k; k < 2; ++k) {
            _s[k].pk = 0xA6E07 + k;
            _s[k].key = vm.addr(_s[k].pk);
        }
    }

    // ---------- money in, owner payments ----------

    function deposit(uint256 amount) external {
        amount = bound(amount, 1, 3000 * U);
        token.mint(address(this), amount);
        vault.deposit(amount);
        deposits += amount;
    }

    function pay(uint256 who, uint256 amount) external {
        _pay(payees[who % payees.length], bound(amount, 1, 800 * U));
    }

    function _pay(address to, uint256 amount) internal {
        uint256 releaseAt = block.timestamp + vault.recallWindow();
        vm.prank(owner);
        try vault.execute(HoldfastVault.Pay(to, amount, nonce++, block.timestamp), "") returns (uint256 id) {
            authorized[to] += amount;
            if (id == 0) _instant(to, amount, true);
            else _queue(id, to, amount, releaseAt, false);
        } catch {}
    }

    /// Pays a bonded payee exactly its remaining instant capacity (or one unit over), to press on the bond limit.
    function payToCapacity(uint256 who, bool over) external {
        address to = payees[who % payees.length];
        uint256 amount = registry.instantCapacity(to) + (over ? 1 : 0);
        _pay(to, amount == 0 ? 1 : amount);
    }

    function recall(uint256 i) external {
        if (ids.length == 0) return;
        uint256 id = ids[i % ids.length];
        vm.prank(owner);
        try vault.recall(id, nonce++, "") {
            GP storage g = ghost[id];
            if (g.done || g.queuedSeq < lastKillSeq) ranAfterKill = true;
            g.done = true;
        } catch {}
    }

    function release(uint256 i) external {
        if (ids.length == 0) return;
        _release(ids[i % ids.length]);
    }

    /// Lands exactly one second before, or exactly at, a pending payment's releaseAt, then tries it.
    function releaseAtEdge(uint256 i, bool early) external {
        if (ids.length == 0) return;
        uint256 id = ids[i % ids.length];
        uint256 due = ghost[id].releaseAt;
        if (due == type(uint256).max) return;
        uint256 target = early ? due - 1 : due;
        if (target > block.timestamp && target - block.timestamp <= 91 days) vm.warp(target);
        _release(id);
    }

    /// Approves an agent hold (the first live one from index i), then tries to release it in the same second.
    function approve(uint256 i) external {
        if (ids.length == 0) return;
        i %= ids.length;
        uint256 id = ids[i];
        for (uint256 j; j < ids.length; ++j) {
            GP storage c = ghost[ids[(i + j) % ids.length]];
            if (c.needsApproval && !c.done && c.queuedSeq > lastKillSeq) {
                id = ids[(i + j) % ids.length];
                break;
            }
        }
        uint256 releaseAt = block.timestamp + vault.recallWindow();
        vm.prank(owner);
        try vault.approve(id, nonce++, "") {
            GP storage g = ghost[id];
            if (g.done || g.queuedSeq < lastKillSeq || !g.needsApproval) ranAfterKill = true;
            (g.needsApproval, g.releaseAt) = (false, releaseAt);
            _release(id);
        } catch {}
    }

    // ---------- guardian ----------

    function guardianCancelAll(uint256 r) external {
        if (r % 3 != 0) return; // keep the vault unfrozen most of the time
        bytes32 next = LamportKey.pkHash(_g(gIdx + 1));
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(_g(gIdx), vault.guardianMessage("CANCEL_ALL", next));
        (uint256 bal, uint256 out) = _snap();
        vm.prank(relayer);
        try vault.guardianCancelAll(sig, other, next) {
            ++gIdx;
            lastCancelSeq = lastKillSeq = lastGuardianSeq = ++seq;
        } catch {
            guardianBlocked = true;
        }
        _checkUnmoved(bal, out);
    }

    function unfreeze() external {
        if (!vault.frozen()) return;
        bytes32 next = LamportKey.pkHash(_g(gIdx + 1));
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(_g(gIdx), vault.guardianMessage("UNFREEZE", next));
        (uint256 bal, uint256 out) = _snap();
        vm.prank(owner);
        try vault.unfreeze(nonce++, block.timestamp, "", sig, other, next) {
            ++gIdx;
            lastGuardianSeq = ++seq;
        } catch {
            guardianBlocked = true;
        }
        _checkUnmoved(bal, out);
    }

    /// Owner key lost: recovery secret + guardian Lamport signature, queued for recallWindow.
    function recoverOwner() external {
        if (!vault.frozen()) return;
        address newOwner = makeAddr(string.concat("owner-", vm.toString(++ownerCount)));
        bytes32 nextRec = keccak256(abi.encodePacked(_sec(sIdx + 1)));
        bytes32 next = LamportKey.pkHash(_g(gIdx + 1));
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(_g(gIdx), vault.recoveryMessage(newOwner, nextRec, next));
        uint256 eta = block.timestamp + vault.recallWindow();
        (uint256 bal, uint256 out) = _snap();
        try vault.recoverOwner(newOwner, _sec(sIdx), nextRec, sig, other, next) {
            ++gIdx;
            ++sIdx;
            lastGuardianSeq = ++seq;
            _recoveryQ = GQ(eta, seq, newOwner, true);
        } catch {
            guardianBlocked = true;
        }
        _checkUnmoved(bal, out);
    }

    function executeRecovery() external {
        (uint256 bal, uint256 out) = _snap();
        try vault.executeRecovery() {
            GQ memory q = _recoveryQ;
            if (q.queuedSeq < lastCancelSeq) ranAfterCancel = true;
            if (!q.queued || q.queuedSeq != lastGuardianSeq || block.timestamp < q.eta) queueBreach = true;
            if (vault.owner() != q.newOwner) queueBreach = true;
            owner = q.newOwner;
            _recoveryQ.queued = false;
            lastKillSeq = ++seq;
        } catch {}
        _checkUnmoved(bal, out); // recovery hands over the vault, it never pays anyone
    }

    function rescue(uint256 r) external {
        if (r % 4 != 0) return; // a rescue empties the vault; keep it rare
        uint256 bal = token.balanceOf(address(vault));
        vm.prank(owner);
        try vault.rescue(nonce++, block.timestamp, "") {
            rescued += bal;
            lastKillSeq = ++seq;
        } catch {}
    }

    // ---------- settings ----------

    function queueLooserCap(uint256 delta) external {
        uint256 cap = vault.instantCap() + bound(delta, 1, 300 * U);
        uint256 window = vault.recallWindow();
        HoldfastVault.Settings memory s =
            HoldfastVault.Settings(cap, window, vault.guardianPkHash(), recovery, nonce++, block.timestamp);
        vm.prank(owner);
        try vault.updateSettings(s, "") {
            _settingsQ = GQ(block.timestamp + window, ++seq, address(0), true);
        } catch {}
    }

    function executeSettings() external {
        try vault.executeSettings() {
            GQ memory q = _settingsQ;
            if (q.queuedSeq < lastCancelSeq) ranAfterCancel = true;
            if (q.queuedSeq < lastKillSeq) ranAfterKill = true;
            if (!q.queued || block.timestamp < q.eta) queueBreach = true;
            _settingsQ.queued = false;
        } catch {}
    }

    // ---------- agent sessions ----------

    function grantSession(uint256 k, uint256 budget, uint256 life, uint256 mask) external {
        GS storage s = _s[k % 2];
        budget = bound(budget, 0, 2000 * U);
        life = bound(life, 1, 20 days);
        mask = bound(mask, 0, (1 << payees.length) - 1);
        address[] memory list = _list(mask);
        uint256 start = block.timestamp + vault.recallWindow();
        vm.prank(owner);
        try vault.grantSession(s.key, budget, block.timestamp + life, list, nonce++, block.timestamp, "") {
            _s[k % 2] = GS(s.pk, s.key, budget, block.timestamp + life, start, ++seq, 0, mask, false, true);
        } catch {}
    }

    function revokeSession(uint256 k) external {
        GS storage s = _s[k % 2];
        vm.prank(owner);
        try vault.revokeSession(s.key, nonce++, block.timestamp, "") {
            s.revoked = true;
        } catch {}
    }

    function sessionPay(uint256 k, uint256 who, uint256 amount) external {
        GS storage s = _s[k % 2];
        uint256 w = who % payees.length;
        address to = payees[w];
        amount = bound(amount, 1, 800 * U);
        HoldfastVault.SessionPay memory p =
            HoldfastVault.SessionPay(to, amount, invoiceN, block.timestamp, keccak256(abi.encode("invoice", invoiceN)));
        ++invoiceN;
        bytes memory sig = _sessionSig(s.pk, p);
        try vault.executeSession(p, sig) returns (uint256 id) {
            if (
                !s.granted || s.revoked || block.timestamp < s.start || block.timestamp > s.expiry
                    || s.spent + amount > s.budget || s.grantSeq < lastKillSeq
            ) sessionBreach = true;
            if (s.grantSeq < lastCancelSeq) ranAfterCancel = true;
            s.spent += amount;
            authorized[to] += amount;
            if (id == 0) _instant(to, amount, (s.mask >> w) & 1 == 1);
            else _queue(id, to, amount, type(uint256).max, true);
        } catch {}
    }

    /// Lands one second before / at the session start, or at / one second after its expiry, then pays a listed payee.
    function sessionPayAtEdge(uint256 k, uint256 edge, uint256 amount) external {
        GS storage s = _s[k % 2];
        if (!s.granted) return;
        uint256[4] memory edges = [s.start - 1, s.start, s.expiry, s.expiry + 1];
        uint256 target = edges[edge % 4];
        if (target > block.timestamp) vm.warp(target);
        this.sessionPay(k, 0, amount); // payee 0 = pharmacy (bonded)
    }

    // ---------- payees ----------

    function registerPayee(uint256 bond) external {
        if (registered >= 4) return;
        string[4] memory names = ["Vendor Alpha", "Vendor Bravo", "Vendor Charlie", "Vendor Delta"];
        _addPayee(makeAddr(names[registered]), names[registered], bound(bond, 1, 1500 * U));
        ++registered;
    }

    function registerLookalike(uint256 i) external {
        string[5] memory fakes = ["Kestre1 Pharmacy", "KESTREL-HAULAGE", "kestre| haulage", "K3strel.Pharmacy", "Kestrel Pharrnacy"];
        address fake = makeAddr("lookalike");
        token.mint(fake, 10 * U);
        vm.startPrank(fake);
        token.approve(address(registry), 10 * U);
        try registry.register(fakes[i % 5], 10 * U) {
            lookalikeRegistered = true;
        } catch {}
        vm.stopPrank();
    }

    // ---------- clock ----------

    function warp(uint256 choice, uint256 raw) external {
        uint256 w = vault.recallWindow();
        uint256[6] memory dt = [uint256(1), w > 1 ? w - 1 : 1, w, w + 1, 1 days, bound(raw, 1, 31 days)];
        vm.warp(block.timestamp + dt[choice % 6]);
    }

    // ---------- views for the invariants ----------

    function payeeCount() external view returns (uint256) {
        return payees.length;
    }

    function idCount() external view returns (uint256) {
        return ids.length;
    }

    /// Instant inflow to `payee` in the trailing BOND_WINDOW seconds, from the handler's own log.
    function trailingInstant(address payee) external view returns (uint256 sum) {
        Instant[] storage xs = _instants[payee];
        for (uint256 i; i < xs.length; ++i) {
            if (xs[i].ts + BOND_WINDOW > block.timestamp) sum += xs[i].amount;
        }
    }

    /// Sum of ghost payments that should still be live (not paid, recalled or killed).
    function liveHeld() external view returns (uint256 sum) {
        for (uint256 i; i < ids.length; ++i) {
            GP storage g = ghost[ids[i]];
            if (!g.done && g.queuedSeq > lastKillSeq) sum += g.amount;
        }
    }

    function session(uint256 k) external view returns (address key, uint256 budget) {
        return (_s[k].key, _s[k].budget);
    }

    // ---------- internal ----------

    function _release(uint256 id) internal {
        GP storage g = ghost[id];
        bool wasFrozen = vault.frozen();
        uint256 before = token.outTo(g.to);
        try vault.release(id) {
            if (g.needsApproval || block.timestamp < g.releaseAt) earlyRelease = true;
            if (g.queuedSeq < lastCancelSeq) ranAfterCancel = true;
            if (g.queuedSeq < lastKillSeq || g.done) ranAfterKill = true;
            if (wasFrozen) frozenMoved = true;
            if (token.outTo(g.to) != before + g.amount) wrongPayout = true;
            g.done = true;
        } catch {}
    }

    function _instant(address to, uint256 amount, bool listed) internal {
        if (bondOf[to] == 0 || isLookalike[to] || !listed) ineligibleInstant = true;
        _instants[to].push(Instant(block.timestamp, amount));
    }

    function _queue(uint256 id, address to, uint256 amount, uint256 releaseAt, bool needsApproval) internal {
        ghost[id] = GP(to, amount, releaseAt, ++seq, needsApproval, false);
        ids.push(id);
    }

    function _addPayee(address who, string memory name, uint256 bond) internal {
        token.mint(who, bond);
        vm.startPrank(who);
        token.approve(address(registry), bond);
        registry.register(name, bond);
        vm.stopPrank();
        bondOf[who] = bond;
        payees.push(who);
    }

    function _list(uint256 mask) internal view returns (address[] memory list) {
        uint256 n;
        for (uint256 i; i < payees.length; ++i) {
            if ((mask >> i) & 1 == 1) ++n;
        }
        list = new address[](n);
        n = 0;
        for (uint256 i; i < payees.length; ++i) {
            if ((mask >> i) & 1 == 1) list[n++] = payees[i];
        }
    }

    function _sessionSig(uint256 pk, HoldfastVault.SessionPay memory p) internal view returns (bytes memory) {
        bytes32 structHash =
            keccak256(abi.encode(vault.SESSION_PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline, p.invoiceHash));
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(pk, keccak256(abi.encodePacked("\x19\x01", vault.domainSeparator(), structHash)));
        return abi.encodePacked(r, s, v);
    }

    function _snap() internal view returns (uint256, uint256) {
        return (token.balanceOf(address(vault)), token.totalOut());
    }

    function _checkUnmoved(uint256 bal, uint256 out) internal {
        if (token.balanceOf(address(vault)) != bal || token.totalOut() != out) guardianMovedFunds = true;
    }

    function _g(uint256 i) internal pure returns (bytes32) {
        return keccak256(abi.encode("guardian", i));
    }

    function _sec(uint256 i) internal pure returns (bytes32) {
        return keccak256(abi.encode("owner-recovery", i));
    }
}

contract HoldfastInvariantTest is StdInvariant, Test {
    uint256 constant U = 1e6;

    TrackedTUSD8 token;
    PayeeBondRegistry registry;
    HoldfastVault vault;
    VaultHandler h;
    address recovery = makeAddr("recovery");

    function setUp() public {
        vm.warp(1_800_000_000);
        address owner = makeAddr("owner-0");
        token = new TrackedTUSD8();
        registry = new PayeeBondRegistry(token, makeAddr("arbiter"), 120, 30 days, 30 days, IERC8004Identity(address(0)));
        HoldfastFactory factory = new HoldfastFactory(token, registry);
        vm.prank(owner);
        vault = HoldfastVault(
            factory.createVault(
                owner,
                1000 * U,
                600,
                LamportKey.pkHash(keccak256(abi.encode("guardian", uint256(0)))),
                recovery,
                keccak256(abi.encodePacked(keccak256(abi.encode("owner-recovery", uint256(0)))))
            )
        );
        registry.setVault(address(vault), true);
        token.watch(address(vault));
        h = new VaultHandler(token, registry, vault, owner, recovery);
        h.deposit(3000 * U);
        targetContract(address(h));
    }

    /// Guardian actions never change the vault balance and never send tokens anywhere; the guardian (via its relayer)
    /// never receives anything; and a valid guardian action is never blocked.
    function invariant_guardianNeverMovesFunds() public view {
        assertFalse(h.guardianMovedFunds(), "guardian action moved funds");
        assertFalse(h.guardianBlocked(), "valid guardian action reverted");
        assertEq(token.outTo(h.relayer()), 0, "guardian relayer received tokens");
    }

    /// Every token leaving the vault goes to recoveryAddress (exactly what rescue swept) or to a payee some successful
    /// owner/session intent named, and never more than those intents authorized. The new owner after recovery gets
    /// nothing from the vault directly.
    function invariant_outflowsOnlyToPayeesOrRecovery() public view {
        for (uint256 i; i < token.destCount(); ++i) {
            address d = token.dests(i);
            if (d == recovery) {
                assertEq(token.outTo(d), h.rescued(), "recovery outflow != rescued");
            } else {
                assertGt(h.authorized(d), 0, "outflow to an address no intent named");
                assertLe(token.outTo(d), h.authorized(d), "outflow above authorized");
            }
        }
        assertFalse(h.wrongPayout(), "release paid the wrong amount");
    }

    function invariant_noHeldPaymentReleasesEarly() public view {
        assertFalse(h.earlyRelease(), "held payment released before its window (or before approval)");
        assertFalse(h.frozenMoved(), "payment released while frozen");
    }

    /// Nothing queued before a guardianCancelAll (payments, approvals, settings, sessions, recovery) runs after it;
    /// the same for rescue and executeRecovery, which also bump cancelEpoch.
    function invariant_cancelAllKillsEverythingQueued() public view {
        assertFalse(h.ranAfterCancel(), "something queued before cancel-all ran after it");
        assertFalse(h.ranAfterKill(), "something queued before a rescue/recovery ran after it");
        assertFalse(h.queueBreach(), "settings or recovery applied early");
    }

    function invariant_sessionWithinBudgetExpiryAndRevoke() public view {
        assertFalse(h.sessionBreach(), "session paid over budget, outside its time, after revoke or after a kill");
        for (uint256 k; k < 2; ++k) {
            (address key, uint256 budget) = h.session(k);
            (, uint256 spent,,,,) = vault.sessions(key);
            assertLe(spent, budget, "session spent > budget");
        }
    }

    /// Instant lane only to bonded, listed payees; a payee's instant inflow over any trailing 30 days stays within its bond.
    function invariant_payeeTrailingInstantWithinBond() public view {
        assertFalse(h.ineligibleInstant(), "instant payment to an unbonded, lookalike or unlisted payee");
        assertFalse(h.lookalikeRegistered(), "lookalike name registered");
        for (uint256 i; i < h.payeeCount(); ++i) {
            address p = h.payees(i);
            assertLe(h.trailingInstant(p), h.bondOf(p), "trailing 30-day instant total > bond");
        }
    }

    /// Conservation: balance + every tracked outflow == deposits; the vault can always cover what it holds.
    function invariant_conservationAndSolvency() public view {
        uint256 bal = token.balanceOf(address(vault));
        assertEq(bal + token.totalOut(), h.deposits(), "balance + outflows != deposits");
        assertGe(bal, vault.held(), "held exceeds balance");
        assertEq(h.liveHeld(), vault.held(), "held != sum of live pending payments");
    }
}
