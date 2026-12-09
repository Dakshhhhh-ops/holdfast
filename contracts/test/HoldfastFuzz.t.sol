// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {PayeeBondRegistry, IERC8004Identity} from "../src/PayeeBondRegistry.sol";
import {HoldfastVault} from "../src/HoldfastVault.sol";
import {HoldfastFactory} from "../src/HoldfastFactory.sol";
import {LamportKey} from "./LamportKey.sol";

/// Fuzz tests on amounts and timestamps: the instant/held split, recall window edges (+-1 s), session start and
/// expiry edges, session budget, settings and recovery etas, and the 30-day bond bucket rollover.
contract HoldfastFuzzTest is Test {
    uint256 constant U = 1e6;
    uint256 constant T0 = 1_800_000_000;
    bytes32 constant G0 = keccak256("guardian-0");
    bytes32 constant G1 = keccak256("guardian-1");
    bytes32 constant S0 = keccak256("owner-recovery-0");
    bytes32 constant S1 = keccak256("owner-recovery-1");
    uint256 constant AGENT_PK = 0xA6E07;

    MockTUSD8 token;
    PayeeBondRegistry registry;
    HoldfastFactory factory;
    HoldfastVault vault;
    address owner = makeAddr("owner");
    address recovery = makeAddr("recovery");
    address pharmacy = makeAddr("pharmacy"); // bond 500
    address haulage = makeAddr("haulage"); // bond 2000
    address scammer = makeAddr("scammer"); // unbonded
    address agent;
    uint256 nonce;

    function setUp() public {
        vm.warp(T0);
        agent = vm.addr(AGENT_PK);
        token = new MockTUSD8();
        registry = new PayeeBondRegistry(token, makeAddr("arbiter"), 120, 30 days, 30 days, IERC8004Identity(address(0)));
        factory = new HoldfastFactory(token, registry);
        vault = _vault(1000 * U, 600);
        _register(pharmacy, "Kestrel Pharmacy", 500 * U);
        _register(haulage, "Kestrel Haulage", 2000 * U);
    }

    // ---------- helpers ----------

    function _vault(uint256 cap, uint256 window) internal returns (HoldfastVault v) {
        vm.prank(owner);
        v = HoldfastVault(
            factory.createVault(owner, cap, window, LamportKey.pkHash(G0), recovery, keccak256(abi.encodePacked(S0)))
        );
        registry.setVault(address(v), true);
        token.mint(owner, 5000 * U);
        vm.startPrank(owner);
        token.approve(address(v), type(uint256).max);
        v.deposit(5000 * U);
        vm.stopPrank();
    }

    function _register(address who, string memory name, uint256 bond) internal {
        token.mint(who, bond);
        vm.startPrank(who);
        token.approve(address(registry), bond);
        registry.register(name, bond);
        vm.stopPrank();
    }

    function _pay(HoldfastVault v, address to, uint256 amount) internal returns (uint256) {
        vm.prank(owner);
        return v.execute(HoldfastVault.Pay(to, amount, nonce++, block.timestamp), "");
    }

    function _grant(HoldfastVault v, uint256 budget, uint256 expiry) internal {
        address[] memory list = new address[](1);
        list[0] = pharmacy;
        vm.prank(owner);
        v.grantSession(agent, budget, expiry, list, nonce++, block.timestamp, "");
    }

    function _agentPay(HoldfastVault v, address to, uint256 amount) internal returns (uint256) {
        (HoldfastVault.SessionPay memory p, bytes memory sig) = _agentIntent(v, to, amount);
        return v.executeSession(p, sig);
    }

    /// Signed before any vm.expectRevert, so the view calls here don't eat the expectation.
    function _agentIntent(HoldfastVault v, address to, uint256 amount)
        internal
        returns (HoldfastVault.SessionPay memory p, bytes memory sig)
    {
        p = HoldfastVault.SessionPay(to, amount, nonce, block.timestamp, keccak256(abi.encode("invoice", nonce)));
        ++nonce;
        bytes32 structHash =
            keccak256(abi.encode(v.SESSION_PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline, p.invoiceHash));
        (uint8 vv, bytes32 r, bytes32 s) =
            vm.sign(AGENT_PK, keccak256(abi.encodePacked("\x19\x01", v.domainSeparator(), structHash)));
        sig = abi.encodePacked(r, s, vv);
    }

    function _cancelAll(HoldfastVault v) internal {
        bytes32 next = LamportKey.pkHash(G1);
        (bytes32[256] memory sig, bytes32[256] memory other) = LamportKey.sign(G0, v.guardianMessage("CANCEL_ALL", next));
        v.guardianCancelAll(sig, other, next);
    }

    // ---------- amounts ----------

    /// Instant iff amount <= the payee's free capacity and <= the vault's instantCap; otherwise held, never lost.
    function testFuzz_InstantIffWithinBondAndCap(uint256 amount, bool toHaulage) public {
        amount = bound(amount, 1, 4000 * U);
        address to = toHaulage ? haulage : pharmacy;
        uint256 bond = toHaulage ? 2000 * U : 500 * U;
        uint256 id = _pay(vault, to, amount);
        bool instant = amount <= bond && amount <= 1000 * U;
        assertEq(id == 0, instant);
        assertEq(token.balanceOf(to), instant ? amount : 0);
        assertEq(vault.held(), instant ? 0 : amount);
        assertEq(token.balanceOf(address(vault)), instant ? 5000 * U - amount : 5000 * U);
    }

    /// Second payment in the same period lands exactly on, one under, or one over the instantCap.
    function testFuzz_InstantCapEdge(uint256 first, uint8 off) public {
        first = bound(first, 1, 1000 * U - 2);
        int256 o = int256(uint256(off % 3)) - 1; // -1, 0, +1
        assertEq(_pay(vault, haulage, first), 0);
        uint256 second = uint256(int256(1000 * U - first) + o);
        uint256 id = _pay(vault, haulage, second);
        assertEq(id == 0, o <= 0);
        assertEq(token.balanceOf(haulage), first + (o <= 0 ? second : 0));
    }

    function testFuzz_ZeroOrOverBalanceReverts(uint256 amount) public {
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.BadParams.selector);
        vault.execute(HoldfastVault.Pay(scammer, 0, nonce++, block.timestamp), "");

        _pay(vault, scammer, 1000 * U); // held money is reserved
        amount = bound(amount, 4000 * U + 1, type(uint128).max);
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.Insufficient.selector);
        vault.execute(HoldfastVault.Pay(pharmacy, amount, nonce++, block.timestamp), "");
    }

    // ---------- recall window ----------

    /// A held payment releases at exactly t0 + window, never one second earlier.
    function testFuzz_RecallWindowEdge(uint256 window, uint256 dt) public {
        window = bound(window, 60, 90 days); // MIN_WINDOW
        dt = bound(dt, 0, window + 2);
        HoldfastVault v = _vault(1000 * U, window);
        uint256 id = _pay(v, scammer, 10 * U);
        assertGt(id, 0);
        if (window > 0) {
            vm.warp(T0 + window - 1);
            vm.expectRevert(HoldfastVault.TooEarly.selector);
            v.release(id);
        }
        vm.warp(T0 + dt);
        if (dt < window) {
            vm.expectRevert(HoldfastVault.TooEarly.selector);
            v.release(id);
            vm.warp(T0 + window);
        }
        v.release(id);
        assertEq(token.balanceOf(scammer), 10 * U);
    }

    /// An agent hold never releases until approved; after approval it waits a full window from the approval time.
    function testFuzz_ApprovedAgentHoldWindowEdge(uint256 window, uint256 delay) public {
        window = bound(window, 60, 90 days);
        delay = bound(delay, 0, 60 days);
        HoldfastVault v = _vault(1000 * U, window);
        _grant(v, 100 * U, T0 + window + 1);
        vm.warp(T0 + window);
        uint256 id = _agentPay(v, scammer, 5 * U);
        assertGt(id, 0);

        vm.warp(block.timestamp + delay);
        vm.expectRevert(HoldfastVault.NeedsApproval.selector);
        v.release(id);

        vm.prank(owner);
        v.approve(id, nonce++, "");
        uint256 approvedAt = block.timestamp;
        vm.warp(approvedAt + window - 1);
        vm.expectRevert(HoldfastVault.TooEarly.selector);
        v.release(id);
        vm.warp(approvedAt + window);
        v.release(id);
        assertEq(token.balanceOf(scammer), 5 * U);
    }

    // ---------- sessions ----------

    /// A session pays only in [grant + window, expiry]: TooEarly before, SessionExpired after (expiry checked first).
    function testFuzz_SessionStartAndExpiryEdges(uint256 window, uint256 life, uint256 dt) public {
        window = bound(window, 60, 30 days);
        life = bound(life, 1, 60 days);
        dt = bound(dt, 0, life + window + 2);
        HoldfastVault v = _vault(1000 * U, window);
        _grant(v, 100 * U, T0 + life);
        vm.warp(T0 + dt);
        (HoldfastVault.SessionPay memory p, bytes memory sig) = _agentIntent(v, pharmacy, 1 * U);
        if (dt > life) vm.expectRevert(HoldfastVault.SessionExpired.selector);
        else if (dt < window) vm.expectRevert(HoldfastVault.TooEarly.selector);
        uint256 id = v.executeSession(p, sig);
        if (dt <= life && dt >= window) {
            assertEq(id, 0);
            assertEq(token.balanceOf(pharmacy), 1 * U);
        }
    }

    function testFuzz_SessionStartExactSecond(uint256 window) public {
        window = bound(window, 60, 30 days);
        HoldfastVault v = _vault(1000 * U, window);
        _grant(v, 100 * U, T0 + window + 1);
        vm.warp(T0 + window - 1);
        (HoldfastVault.SessionPay memory p, bytes memory sig) = _agentIntent(v, pharmacy, 1 * U);
        vm.expectRevert(HoldfastVault.TooEarly.selector);
        v.executeSession(p, sig);
        vm.warp(T0 + window);
        assertEq(_agentPay(v, pharmacy, 1 * U), 0);
        vm.warp(T0 + window + 1); // == expiry: still valid
        assertEq(_agentPay(v, pharmacy, 1 * U), 0);
        vm.warp(T0 + window + 2);
        (p, sig) = _agentIntent(v, pharmacy, 1 * U);
        vm.expectRevert(HoldfastVault.SessionExpired.selector);
        v.executeSession(p, sig);
    }

    /// Spending lands exactly on, one under, or one over the budget; held payments count too.
    function testFuzz_SessionBudgetEdge(uint256 budget, uint256 first, uint8 off) public {
        budget = bound(budget, 3, 400 * U);
        first = bound(first, 1, budget - 2);
        int256 o = int256(uint256(off % 3)) - 1;
        _grant(vault, budget, T0 + 1 days);
        vm.warp(T0 + 600);
        _agentPay(vault, scammer, first); // held, still counts
        uint256 second = uint256(int256(budget - first) + o);
        (HoldfastVault.SessionPay memory p, bytes memory sig) = _agentIntent(vault, pharmacy, second);
        if (o > 0) vm.expectRevert(HoldfastVault.OverBudget.selector);
        vault.executeSession(p, sig);
        (, uint256 spent,,,,) = vault.sessions(agent);
        assertEq(spent, first + (o > 0 ? 0 : second));
        assertLe(spent, budget);
    }

    // ---------- queued changes ----------

    function testFuzz_SettingsLooseningEtaEdge(uint256 window, uint256 dt) public {
        window = bound(window, 60, 90 days);
        dt = bound(dt, 0, window + 2);
        HoldfastVault v = _vault(1000 * U, window);
        vm.prank(owner);
        v.updateSettings(
            HoldfastVault.Settings(2000 * U, window, LamportKey.pkHash(G0), recovery, nonce++, block.timestamp), ""
        );
        assertEq(v.instantCap(), 1000 * U);
        vm.warp(T0 + window - 1);
        vm.expectRevert(HoldfastVault.TooEarly.selector);
        v.executeSettings();
        vm.warp(T0 + dt);
        if (dt < window) {
            vm.expectRevert(HoldfastVault.TooEarly.selector);
            v.executeSettings();
        } else {
            v.executeSettings();
            assertEq(v.instantCap(), 2000 * U);
        }
    }

    function testFuzz_RecoveryEtaEdge(uint256 window, uint256 dt) public {
        window = bound(window, 60, 90 days);
        dt = bound(dt, 0, window + 2);
        HoldfastVault v = _vault(1000 * U, window);
        _cancelAll(v); // freezes, guardian key -> G1
        address newOwner = makeAddr("new-owner");
        bytes32 nextRec = keccak256(abi.encodePacked(S1));
        bytes32 next = LamportKey.pkHash(keccak256("guardian-2"));
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(G1, v.recoveryMessage(newOwner, nextRec, next));
        v.recoverOwner(newOwner, S0, nextRec, sig, other, next);
        uint256 queuedAt = block.timestamp;
        vm.warp(queuedAt + window - 1);
        vm.expectRevert(HoldfastVault.TooEarly.selector);
        v.executeRecovery();
        vm.warp(queuedAt + dt);
        if (dt < window) {
            vm.expectRevert(HoldfastVault.TooEarly.selector);
            v.executeRecovery();
        } else {
            v.executeRecovery();
            assertEq(v.owner(), newOwner);
            assertFalse(v.frozen());
            assertEq(token.balanceOf(address(v)), 5000 * U); // recovery never moves funds
        }
    }

    // ---------- 30-day bond buckets ----------

    /// A payee that used its whole bond gets it back only once the paid day's bucket is 31 days old, and never within
    /// 30 days of the payment.
    function testFuzz_BucketRolloverEdge(uint256 start, uint256 gap) public {
        start = bound(start, T0, T0 + 365 days);
        gap = bound(gap, 0, 40 days);
        vm.warp(start);
        HoldfastVault v = _vault(type(uint128).max, 600);
        assertEq(_pay(v, pharmacy, 500 * U), 0);
        assertEq(registry.instantCapacity(pharmacy), 0);

        vm.warp(start + gap);
        bool freed = (start + gap) / 1 days - start / 1 days > 30;
        assertEq(registry.instantCapacity(pharmacy), freed ? 500 * U : 0);
        if (gap < 30 days) assertFalse(freed);
        assertEq(_pay(v, pharmacy, 1 * U) == 0, freed);
    }

    /// The exact second the bucket rolls: one second before day d0 + 31 nothing is free, at it the full bond is.
    function testFuzz_BucketRolloverExactSecond(uint256 start) public {
        start = bound(start, T0, T0 + 365 days);
        vm.warp(start);
        HoldfastVault v = _vault(type(uint128).max, 600);
        assertEq(_pay(v, pharmacy, 500 * U), 0);
        uint256 freeAt = (start / 1 days + 31) * 1 days;
        vm.warp(freeAt - 1);
        assertEq(registry.instantCapacity(pharmacy), 0);
        assertGt(_pay(v, pharmacy, 1 * U), 0);
        vm.warp(freeAt);
        assertEq(registry.instantCapacity(pharmacy), 500 * U);
        assertEq(_pay(v, pharmacy, 500 * U), 0);
    }

    /// Two partial payments days apart: capacity is the bond minus whatever is still inside the 31 buckets.
    function testFuzz_BucketPartialRollover(uint256 a, uint256 b, uint256 gap1, uint256 gap2) public {
        a = bound(a, 1, 499 * U);
        b = bound(b, 1, 500 * U - a);
        gap1 = bound(gap1, 0, 35 days);
        gap2 = bound(gap2, 0, 35 days);
        HoldfastVault v = _vault(type(uint128).max, 600);
        uint256 t1 = block.timestamp;
        assertEq(_pay(v, pharmacy, a), 0);
        vm.warp(t1 + gap1);
        uint256 t2 = block.timestamp;
        assertEq(_pay(v, pharmacy, b) == 0, t2 / 1 days - t1 / 1 days > 30 || a + b <= 500 * U);
        vm.warp(t2 + gap2);
        uint256 day = block.timestamp / 1 days;
        uint256 used = (day - t1 / 1 days <= 30 ? a : 0) + (day - t2 / 1 days <= 30 ? b : 0);
        assertEq(registry.instantCapacity(pharmacy), 500 * U - used);
    }
}
