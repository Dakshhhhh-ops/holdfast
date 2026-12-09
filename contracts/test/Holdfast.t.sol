// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {PayeeBondRegistry, IERC8004Identity} from "../src/PayeeBondRegistry.sol";
import {MockIdentity8004} from "../src/MockIdentity8004.sol";
import {HoldfastVault} from "../src/HoldfastVault.sol";
import {HoldfastFactory} from "../src/HoldfastFactory.sol";
import {LamportKey} from "./LamportKey.sol";

contract HoldfastTest is Test {
    uint256 constant U = 1e6; // 6 decimals
    bytes32 constant G0 = keccak256("guardian-0");
    bytes32 constant G1 = keccak256("guardian-1");
    bytes32 constant G2 = keccak256("guardian-2");
    bytes32 constant S0 = keccak256("owner-recovery-0"); // owner's one-time recovery secrets
    bytes32 constant S1 = keccak256("owner-recovery-1");
    bytes32 constant S2 = keccak256("owner-recovery-2");

    MockTUSD8 token;
    PayeeBondRegistry registry;
    HoldfastFactory factory;
    HoldfastVault vault;
    MockIdentity8004 identity;

    uint256 ownerPk = 0xA11CE;
    address owner;
    address arbiter = makeAddr("arbiter");
    address relayer = makeAddr("relayer");
    address pharmacy = makeAddr("pharmacy");
    address haulage = makeAddr("haulage");
    address scammer = makeAddr("scammer");
    address recovery = makeAddr("recovery");
    uint256 nonce;

    function setUp() public {
        vm.warp(1_800_000_000);
        owner = vm.addr(ownerPk);
        token = new MockTUSD8();
        identity = new MockIdentity8004();
        registry = new PayeeBondRegistry(token, arbiter, 120, 30 days, 30 days, IERC8004Identity(address(identity)));
        factory = new HoldfastFactory(token, registry);
        vm.prank(owner);
        vault = HoldfastVault(factory.createVault(owner, 1000 * U, 600, LamportKey.pkHash(G0), recovery, keccak256(abi.encodePacked(S0))));
        registry.setVault(address(vault), true);

        token.mint(owner, 5000 * U);
        vm.startPrank(owner);
        token.approve(address(vault), type(uint256).max);
        vault.deposit(5000 * U);
        vm.stopPrank();

        _register(pharmacy, "Kestrel Pharmacy", 500 * U);
        _register(haulage, "Kestrel Haulage", 2000 * U);
    }

    // ---------- helpers ----------

    function _register(address who, string memory name, uint256 bond) internal {
        token.mint(who, bond);
        vm.startPrank(who);
        token.approve(address(registry), bond);
        registry.register(name, bond);
        vm.stopPrank();
    }

    function _sign(bytes32 structHash) internal view returns (bytes memory) {
        return _signWith(ownerPk, structHash);
    }

    function _signWith(uint256 pk, bytes32 structHash) internal view returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", vault.domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _payIntent(address to, uint256 amount) internal returns (HoldfastVault.Pay memory p, bytes memory sig) {
        p = HoldfastVault.Pay(to, amount, nonce++, block.timestamp + 1 hours);
        sig = _sign(keccak256(abi.encode(vault.PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline)));
    }

    function _pay(address to, uint256 amount) internal returns (uint256 id) {
        (HoldfastVault.Pay memory p, bytes memory sig) = _payIntent(to, amount);
        vm.prank(relayer);
        return vault.execute(p, sig);
    }

    function _settings(uint256 cap, uint256 window, bytes32 pkHash) internal {
        _settings(cap, window, pkHash, recovery);
    }

    function _settings(uint256 cap, uint256 window, bytes32 pkHash, address rec) internal {
        HoldfastVault.Settings memory s =
            HoldfastVault.Settings(cap, window, pkHash, rec, nonce++, block.timestamp + 1 hours);
        bytes memory sig = _sign(
            keccak256(
                abi.encode(
                    vault.SETTINGS_TYPEHASH(),
                    s.instantCap,
                    s.recallWindow,
                    s.guardianPkHash,
                    s.recoveryAddress,
                    s.nonce,
                    s.deadline
                )
            )
        );
        vm.prank(relayer);
        vault.updateSettings(s, sig);
    }

    function _guardianCancel(bytes32 seed, bytes32 nextSeed) internal {
        bytes32 next = LamportKey.pkHash(nextSeed);
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(seed, vault.guardianMessage("CANCEL_ALL", next));
        vm.prank(relayer);
        vault.guardianCancelAll(sig, other, next);
    }

    /// Owner signature + guardian Lamport signature, both required.
    function _unfreeze(bytes32 seed, bytes32 nextSeed) internal {
        bytes32 next = LamportKey.pkHash(nextSeed);
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(seed, vault.guardianMessage("UNFREEZE", next));
        uint256 n = nonce++;
        uint256 deadline = block.timestamp + 60;
        bytes memory ownerSig = _sign(keccak256(abi.encode(vault.UNFREEZE_TYPEHASH(), n, deadline)));
        vm.prank(relayer);
        vault.unfreeze(n, deadline, ownerSig, sig, other, next);
    }

    function _status(uint256 id) internal view returns (HoldfastVault.Status) {
        return vault.pending(id).status;
    }

    // ---------- demo beats ----------

    function test_Beat1_ScamHeldThenGuardianCancels() public {
        uint256 id = _pay(scammer, 900 * U);
        assertGt(id, 0);
        assertEq(token.balanceOf(scammer), 0);
        assertEq(vault.held(), 900 * U);

        _guardianCancel(G0, G1);
        assertEq(uint8(_status(id)), uint8(HoldfastVault.Status.Cancelled));
        assertTrue(vault.frozen());
        assertEq(vault.held(), 0);
        assertEq(token.balanceOf(address(vault)), 5000 * U); // refund: funds never left

        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(HoldfastVault.Frozen.selector);
        vault.release(id);
    }

    function test_HeldReleasesAfterWindow() public {
        uint256 id = _pay(scammer, 10 * U);
        vm.expectRevert(HoldfastVault.TooEarly.selector);
        vault.release(id);
        vm.warp(block.timestamp + 600);
        vault.release(id);
        assertEq(token.balanceOf(scammer), 10 * U);
        vm.expectRevert(HoldfastVault.NotHeld.selector);
        vault.release(id);
    }

    function test_OwnerRecallsBySignatureAndDirectly() public {
        uint256 a = _pay(scammer, 10 * U);
        uint256 b = _pay(scammer, 20 * U);
        uint256 n = nonce++;
        bytes memory sig = _sign(keccak256(abi.encode(vault.RECALL_TYPEHASH(), a, n)));
        vm.prank(relayer);
        vault.recall(a, n, sig);
        vm.prank(owner);
        vault.recall(b, nonce++, "");
        assertEq(vault.held(), 0);
        assertEq(vault.pendingIds().length, 0);
        vm.prank(relayer);
        vm.expectRevert(HoldfastVault.NonceUsed.selector);
        vault.recall(a, n, sig);
    }

    function test_Beat2_BondedPharmacyInstant() public {
        assertEq(_pay(pharmacy, 18 * U), 0);
        assertEq(token.balanceOf(pharmacy), 18 * U);
        assertEq(registry.instantCapacity(pharmacy), 482 * U);
    }

    function test_Beat3_LookalikeNameRefused() public {
        string[4] memory fakes = ["Kestre1 Haulage", "KESTREL-HAULAGE", "kestre| haulage", "K3strel.Haulage"];
        for (uint256 i; i < fakes.length; ++i) {
            address f = address(uint160(0xF00 + i));
            token.mint(f, 10 * U);
            vm.startPrank(f);
            token.approve(address(registry), 10 * U);
            vm.expectRevert(PayeeBondRegistry.NameTaken.selector);
            registry.register(fakes[i], 10 * U);
            vm.stopPrank();
        }
        assertEq(registry.payeeByName("Kestre1 Haulage").addr, haulage);
    }

    function test_Beat3_RotationWithoutOldKeyFails() public {
        vm.prank(scammer);
        vm.expectRevert(PayeeBondRegistry.NotPayee.selector);
        registry.requestRotation(scammer);
    }

    function test_Beat3_RotationWithOldKeyWaitsDelay() public {
        address fresh = makeAddr("fresh");
        vm.prank(haulage);
        registry.requestRotation(fresh);
        vm.prank(haulage);
        vm.expectRevert(PayeeBondRegistry.TooEarly.selector);
        registry.executeRotation();

        vm.warp(block.timestamp + 120);
        vm.prank(haulage);
        registry.executeRotation();
        assertEq(registry.payeeOf(fresh).addr, fresh);
        assertFalse(registry.isInstantEligible(haulage, 1));
        assertTrue(registry.isInstantEligible(fresh, 1));
    }

    function test_ArbiterFlagsRotation() public {
        vm.prank(haulage);
        registry.requestRotation(scammer);
        vm.prank(arbiter);
        registry.flagRotation(haulage);
        vm.warp(block.timestamp + 120);
        vm.prank(haulage);
        vm.expectRevert(PayeeBondRegistry.NoRotation.selector);
        registry.executeRotation();
    }

    function test_Beat4_QDay_TwentyDrainsOneGuardianCancel() public {
        for (uint256 i; i < 20; ++i) {
            _pay(scammer, 100 * U);
        }
        assertEq(vault.pendingIds().length, 20);
        assertEq(vault.held(), 2000 * U);

        uint256 g = gasleft();
        _guardianCancel(G0, G1);
        emit log_named_uint("guardianCancelAll(20) gas incl. test-side signing", g - gasleft());

        assertEq(vault.pendingIds().length, 0);
        assertEq(vault.held(), 0);
        for (uint256 id = 1; id <= 20; ++id) {
            assertEq(uint8(_status(id)), uint8(HoldfastVault.Status.Cancelled));
        }
        assertTrue(vault.frozen());
        (HoldfastVault.Pay memory p, bytes memory sig) = _payIntent(scammer, 1 * U);
        vm.expectRevert(HoldfastVault.Frozen.selector);
        vault.execute(p, sig);
        assertEq(token.balanceOf(scammer), 0);
    }

    function test_Beat5_BondedScammerOverCapacityHeld() public {
        _register(scammer, "Totally Legit Shop", 50 * U);
        assertEq(_pay(scammer, 40 * U), 0); // instant
        uint256 id = _pay(scammer, 20 * U); // only 10 capacity left
        assertGt(id, 0);
        assertEq(token.balanceOf(scammer), 40 * U);
        vm.warp(block.timestamp + 31 days); // trailing window rolls off
        assertEq(registry.instantCapacity(scammer), 50 * U);
    }

    function test_VaultInstantCapHolds() public {
        _settings(10 * U, 600, LamportKey.pkHash(G0));
        assertGt(_pay(pharmacy, 18 * U), 0);
    }

    function test_UnbondingAndCustodialLoseInstantLane() public {
        vm.prank(pharmacy);
        registry.requestUnbond();
        assertGt(_pay(pharmacy, 1 * U), 0);
        vm.prank(pharmacy);
        vm.expectRevert(PayeeBondRegistry.TooEarly.selector);
        registry.completeUnbond();
        vm.warp(block.timestamp + 30 days);
        vm.prank(pharmacy);
        registry.completeUnbond();
        assertEq(token.balanceOf(pharmacy), 500 * U);

        vm.prank(arbiter);
        registry.setCustodial(haulage, true);
        assertFalse(registry.isInstantEligible(haulage, 1));
    }

    function test_SlashArbiterOnly() public {
        assertEq(_pay(haulage, 300 * U), 0);
        vm.expectRevert(PayeeBondRegistry.NotArbiter.selector);
        registry.slash(haulage, address(vault), 1);
        uint256 before = token.balanceOf(address(vault));
        vm.prank(arbiter);
        registry.slash(haulage, address(vault), 300 * U);
        assertEq(token.balanceOf(address(vault)), before + 300 * U);
        assertEq(registry.instantCapacity(haulage), 1400 * U); // bond 1700, 300 still in the window
    }

    /// A stolen arbiter key can only refund vaults that paid the payee instantly, up to what they paid.
    function test_SlashOnlyRefundsPayingVault() public {
        vm.startPrank(arbiter);
        vm.expectRevert(PayeeBondRegistry.BadAmount.selector);
        registry.slash(haulage, arbiter, 1); // never paid by this address
        vm.expectRevert(PayeeBondRegistry.BadAmount.selector);
        registry.slash(haulage, address(vault), 1); // vault has not paid haulage yet
        vm.stopPrank();
        assertEq(_pay(haulage, 300 * U), 0);
        assertEq(registry.paidBy(registry.idOf(haulage), address(vault)), 300 * U);
        vm.startPrank(arbiter);
        vm.expectRevert(PayeeBondRegistry.BadAmount.selector);
        registry.slash(haulage, scammer, 1);
        vm.expectRevert(PayeeBondRegistry.BadAmount.selector);
        registry.slash(haulage, address(vault), 300 * U + 1);
        registry.slash(haulage, address(vault), 200 * U);
        registry.slash(haulage, address(vault), 100 * U);
        vm.expectRevert(PayeeBondRegistry.BadAmount.selector);
        registry.slash(haulage, address(vault), 1); // fully refunded
        vm.stopPrank();
    }

    /// The owner's instantCap covers any 30-day span: spending it just before a 30-day boundary doesn't free it after.
    function test_InstantCapTrailingWindow() public {
        vm.warp((block.timestamp / 30 days + 1) * 30 days - 1);
        assertEq(_pay(haulage, 1000 * U), 0);
        assertEq(vault.instantSpent(), 1000 * U);
        vm.warp(block.timestamp + 2);
        assertGt(_pay(haulage, 1), 0); // the old per-period counter would have reset here
        vm.warp(block.timestamp + 29 days);
        assertGt(_pay(haulage, 1), 0);
        vm.warp(block.timestamp + 4 days); // past the 33-day worst case
        assertEq(vault.instantSpent(), 0);
        assertEq(_pay(haulage, 1000 * U), 0);
    }

    function test_UnauthorizedVaultFallsBackToHold() public {
        registry.setVault(address(vault), false);
        assertGt(_pay(pharmacy, 18 * U), 0);
        vm.expectRevert(PayeeBondRegistry.NotVault.selector);
        registry.recordInstant(pharmacy, 1);
    }

    // ---------- settings ----------

    function test_SettingsTighteningImmediate() public {
        _settings(100 * U, 3600, LamportKey.pkHash(G0));
        assertEq(vault.instantCap(), 100 * U);
        assertEq(vault.recallWindow(), 3600);
    }

    function test_SettingsLooseningDelayed() public {
        _settings(5000 * U, 600, LamportKey.pkHash(G0));
        assertEq(vault.instantCap(), 1000 * U);
        vm.expectRevert(HoldfastVault.TooEarly.selector);
        vault.executeSettings();
        vm.warp(block.timestamp + 600);
        vault.executeSettings();
        assertEq(vault.instantCap(), 5000 * U);
    }

    /// A change queued before a first guardian snapshots guardianPkHash = 0; it must not wipe the guardian later.
    function test_TighteningDropsStaleQueuedSettings() public {
        vm.prank(owner);
        vault = HoldfastVault(factory.createVault(owner, 1000 * U, 600, bytes32(0), recovery, keccak256(abi.encodePacked(S0))));
        _settings(2000 * U, 600, bytes32(0)); // loosening: queued
        _settings(1000 * U, 600, LamportKey.pkHash(G0)); // first guardian: tightening, applies now
        assertEq(vault.guardianPkHash(), LamportKey.pkHash(G0));
        assertEq(vault.pendingSettings().eta, 0);
        vm.warp(block.timestamp + 601);
        vm.expectRevert(HoldfastVault.NotHeld.selector);
        vault.executeSettings();
        assertEq(vault.guardianPkHash(), LamportKey.pkHash(G0));
        assertEq(vault.instantCap(), 1000 * U);
    }

    function test_GuardianSwapIsDelayedAndCancellable() public {
        _settings(1000 * U, 60, LamportKey.pkHash(G2), scammer); // attacker: shorter window, own guardian + recovery
        assertEq(vault.guardianPkHash(), LamportKey.pkHash(G0));
        _guardianCancel(G0, G1);
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(HoldfastVault.Frozen.selector);
        vault.executeSettings();
        _unfreeze(G1, G2);
        vm.expectRevert(HoldfastVault.NotHeld.selector); // cancelled by the epoch bump
        vault.executeSettings();
        assertEq(vault.recallWindow(), 600);
        assertEq(vault.recoveryAddress(), recovery);
    }

    function test_HugeWindowRefused() public {
        _settings(1000 * U, 90 days, LamportKey.pkHash(G0)); // the max window still applies and holds
        uint256 id = _pay(scammer, 1 * U);
        vm.expectRevert(HoldfastVault.TooEarly.selector);
        vault.release(id);
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.BadParams.selector);
        factory.createVault(owner, 0, 90 days + 1, bytes32(0), recovery, bytes32(0));
    }

    /// A stolen owner key can't make settings changes land in the same transaction: the window has a floor.
    function test_RecallWindowBelowMinimumRefused() public {
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.BadParams.selector);
        factory.createVault(owner, 0, 59, bytes32(0), recovery, bytes32(0));
        uint256 cap = vault.instantCap();
        bytes32 pk = vault.guardianPkHash();
        vm.expectRevert(HoldfastVault.BadParams.selector);
        this.settingsExt(cap, 0, pk);
    }

    function settingsExt(uint256 cap, uint256 window, bytes32 pkHash) external {
        _settings(cap, window, pkHash);
    }

    /// The bond can't be withdrawn while instant payments it backs still count in the capacity window.
    function test_UnbondLockShorterThanWindowRefused() public {
        vm.expectRevert(bytes("unbond lock"));
        new PayeeBondRegistry(token, arbiter, 120, 30 days - 1, 30 days, IERC8004Identity(address(0)));
    }

    // ---------- signatures ----------

    function test_PayReplayExpiryAndWrongSigner() public {
        HoldfastVault.Pay memory p = HoldfastVault.Pay(scammer, 1 * U, 42, block.timestamp + 10);
        bytes32 h = keccak256(abi.encode(vault.PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline));
        bytes memory sig = _sign(h);
        vault.execute(p, sig);
        vm.expectRevert(HoldfastVault.NonceUsed.selector);
        vault.execute(p, sig);

        p.nonce = 43;
        sig = _sign(keccak256(abi.encode(vault.PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline)));
        vm.warp(block.timestamp + 11);
        vm.expectRevert(HoldfastVault.Expired.selector);
        vault.execute(p, sig);

        p.deadline = block.timestamp + 10;
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                vault.domainSeparator(),
                keccak256(abi.encode(vault.PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline))
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xBAD, digest);
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.execute(p, abi.encodePacked(r, s, v));
    }

    function test_SignatureBoundToVaultDomain() public {
        vm.prank(owner);
        HoldfastVault other = HoldfastVault(factory.createVault(owner, 1000 * U, 600, bytes32(0), recovery, bytes32(0)));
        HoldfastVault.Pay memory p = HoldfastVault.Pay(scammer, 1 * U, 7, block.timestamp + 10);
        bytes memory sig = _sign(keccak256(abi.encode(vault.PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline)));
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        other.execute(p, sig);
    }

    // ---------- guardian ----------

    function test_LamportBadSigReverts() public {
        _pay(scammer, 10 * U);
        bytes32 next = LamportKey.pkHash(G1);
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(G2, vault.guardianMessage("CANCEL_ALL", next));
        vm.expectRevert(HoldfastVault.BadGuardianSig.selector);
        vault.guardianCancelAll(sig, other, next);
        assertFalse(vault.frozen());
    }

    function test_LamportKeyIsOneTime() public {
        bytes32 next = LamportKey.pkHash(G1);
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(G0, vault.guardianMessage("CANCEL_ALL", next));
        vault.guardianCancelAll(sig, other, next);
        assertEq(vault.guardianPkHash(), next);
        assertEq(vault.guardianNonce(), 1);

        // replaying the used signature fails (its nextPkHash is now the current key, and the nonce moved on)
        vm.expectRevert(HoldfastVault.BadParams.selector);
        vault.guardianCancelAll(sig, other, next);

        // owner + guardian (next key) unfreeze; then the key after that cancels once more
        _unfreeze(G1, G2);
        assertFalse(vault.frozen());
        assertEq(vault.guardianPkHash(), LamportKey.pkHash(G2));
        _pay(scammer, 1 * U);
        _guardianCancel(G2, G0);
        assertEq(vault.guardianNonce(), 3);
        assertTrue(vault.frozen());
    }

    function test_UnfreezeNeedsOwnerAndGuardian() public {
        _guardianCancel(G0, G1);

        // attacker with the owner key but no guardian key cannot unfreeze
        bytes32 next = LamportKey.pkHash(G2);
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(keccak256("attacker"), vault.guardianMessage("UNFREEZE", next));
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.BadGuardianSig.selector);
        vault.unfreeze(nonce++, block.timestamp, "", sig, other, next);

        // guardian alone (no owner signature) cannot unfreeze
        (sig, other) = LamportKey.sign(G1, vault.guardianMessage("UNFREEZE", next));
        vm.prank(relayer);
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.unfreeze(nonce++, block.timestamp, "", sig, other, next);

        // a CANCEL_ALL signature is not an UNFREEZE signature
        (sig, other) = LamportKey.sign(G1, vault.guardianMessage("CANCEL_ALL", next));
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.BadGuardianSig.selector);
        vault.unfreeze(nonce++, block.timestamp, "", sig, other, next);

        _unfreeze(G1, G2);
        assertFalse(vault.frozen());
    }

    function test_RescueOnlyPaysRecoveryAddress() public {
        _pay(scammer, 100 * U);
        _guardianCancel(G0, G1); // frozen; rescue still works
        uint256 n = nonce++;
        bytes memory sig = _sign(keccak256(abi.encode(vault.RESCUE_TYPEHASH(), n, block.timestamp + 60)));
        vm.prank(scammer); // anyone may submit; destination is fixed
        vault.rescue(n, block.timestamp + 60, sig);
        assertEq(token.balanceOf(recovery), 5000 * U);
        assertEq(token.balanceOf(scammer), 0);
        assertEq(token.balanceOf(address(vault)), 0);

        vm.prank(scammer);
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.rescue(nonce++, block.timestamp, "");
    }

    function test_AttackerCannotRedirectRecoveryQuickly() public {
        _settings(1000 * U, 600, LamportKey.pkHash(G0), scammer); // loosening: queued
        assertEq(vault.recoveryAddress(), recovery);
        vm.prank(owner);
        vault.rescue(nonce++, block.timestamp, "");
        assertEq(token.balanceOf(recovery), 5000 * U);
    }

    function test_RescueInvalidatesHeldPayments() public {
        uint256 id = _pay(scammer, 100 * U);
        vm.prank(owner);
        vault.rescue(nonce++, block.timestamp, "");
        token.mint(address(vault), 100 * U); // fresh deposit must not fund the old payment
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(HoldfastVault.NotHeld.selector);
        vault.release(id);
    }

    function test_GuardianNeverMovesFunds() public {
        for (uint256 i; i < 3; ++i) {
            _pay(scammer, 10 * U);
        }
        _guardianCancel(G0, G1);
        assertEq(token.balanceOf(address(vault)), 5000 * U);
        assertEq(token.balanceOf(relayer), 0);
    }

    function test_CancelAllIsConstantGasWith500Queued() public {
        for (uint256 i; i < 500; ++i) {
            _pay(scammer, 1 * U);
        }
        assertEq(vault.pendingIds().length, 500);
        bytes32 next = LamportKey.pkHash(G1);
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(G0, vault.guardianMessage("CANCEL_ALL", next));
        uint256 g = gasleft();
        vault.guardianCancelAll(sig, other, next);
        uint256 used = g - gasleft();
        emit log_named_uint("guardianCancelAll(500) gas", used);
        assertLt(used, 1_000_000);
        assertEq(vault.pendingIds().length, 0);
        assertEq(uint8(_status(1)), uint8(HoldfastVault.Status.Cancelled));
        assertEq(uint8(_status(500)), uint8(HoldfastVault.Status.Cancelled));
        assertEq(vault.held(), 0);
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.NotHeld.selector);
        vault.recall(250, nonce++, "");
    }

    // ---------- agent sessions ----------

    uint256 agentPk = 0xA6E17;

    function _grant(uint256 budget, uint256 expiry) internal {
        address[] memory payees = new address[](2);
        (payees[0], payees[1]) = (pharmacy, haulage);
        _grant(budget, expiry, payees);
    }

    function _grantSig(address key, uint256 budget, uint256 expiry, address[] memory payees, uint256 n, uint256 dl)
        internal
        view
        returns (bytes memory)
    {
        return _sign(
            keccak256(
                abi.encode(
                    vault.GRANT_SESSION_TYPEHASH(), key, budget, expiry, keccak256(abi.encodePacked(payees)), n, dl
                )
            )
        );
    }

    function _grant(uint256 budget, uint256 expiry, address[] memory payees) internal {
        address key = vm.addr(agentPk);
        uint256 n = nonce++;
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _grantSig(key, budget, expiry, payees, n, dl);
        vm.prank(relayer);
        vault.grantSession(key, budget, expiry, payees, n, dl, sig);
        vm.warp(block.timestamp + vault.recallWindow()); // sessions start after the recall window
    }

    function _none() internal pure returns (address[] memory) {
        return new address[](0);
    }

    /// Thief with the owner key: grant own session, pay, approve, all in one block. Must not get money out,
    /// and the guardian's cancel-all during the wait kills the session.
    function test_Agent_StolenOwnerKeyCannotBypassHoldViaSession() public {
        address key = vm.addr(agentPk);
        uint256 n = nonce++;
        uint256 dl = block.timestamp + 1 hours;
        uint256 bal = token.balanceOf(address(vault));
        vault.grantSession(
            key, 1e30, block.timestamp + 1 days, _none(), n, dl, _grantSig(key, 1e30, block.timestamp + 1 days, _none(), n, dl)
        );
        (HoldfastVault.SessionPay memory p, bytes memory sig) = _sessionPayIntent(agentPk, address(0xBAD), bal);
        vm.expectRevert(HoldfastVault.TooEarly.selector);
        vault.executeSession(p, sig);
        _guardianCancel(G0, G1);
        vm.warp(block.timestamp + vault.recallWindow());
        _unfreeze(G1, G2);
        (p, sig) = _sessionPayIntent(agentPk, address(0xBAD), bal);
        vm.expectRevert(HoldfastVault.SessionCancelled.selector);
        vault.executeSession(p, sig);
        assertEq(token.balanceOf(address(vault)), bal);
    }

    function _revoke() internal {
        address key = vm.addr(agentPk);
        uint256 n = nonce++;
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _sign(keccak256(abi.encode(vault.REVOKE_SESSION_TYPEHASH(), key, n, dl)));
        vm.prank(relayer);
        vault.revokeSession(key, n, dl, sig);
    }

    function _sessionPayIntent(uint256 pk, address to, uint256 amount)
        internal
        returns (HoldfastVault.SessionPay memory p, bytes memory sig)
    {
        return _sessionPayIntent(pk, to, amount, keccak256(abi.encode("invoice", nonce)));
    }

    function _sessionPayIntent(uint256 pk, address to, uint256 amount, bytes32 invoiceHash)
        internal
        returns (HoldfastVault.SessionPay memory p, bytes memory sig)
    {
        p = HoldfastVault.SessionPay(to, amount, nonce++, block.timestamp + 1 hours, invoiceHash);
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                vault.domainSeparator(),
                keccak256(abi.encode(vault.SESSION_PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline, p.invoiceHash))
            )
        );
        (uint8 v, bytes32 r, bytes32 s_) = vm.sign(pk, digest);
        sig = abi.encodePacked(r, s_, v);
    }

    function _agentPay(address to, uint256 amount) internal returns (uint256) {
        (HoldfastVault.SessionPay memory p, bytes memory sig) = _sessionPayIntent(agentPk, to, amount);
        vm.prank(relayer);
        return vault.executeSession(p, sig);
    }

    function _approve(uint256 id) internal {
        uint256 n = nonce++;
        bytes memory sig = _sign(keccak256(abi.encode(vault.APPROVE_TYPEHASH(), id, n)));
        vm.prank(relayer);
        vault.approve(id, n, sig);
    }

    function _expectAgentRevert(bytes4 err, address to, uint256 amount) internal {
        (HoldfastVault.SessionPay memory p, bytes memory sig) = _sessionPayIntent(agentPk, to, amount);
        vm.prank(relayer);
        vm.expectRevert(err);
        vault.executeSession(p, sig);
    }

    function test_Agent_PaysBondedPayeeInstantly() public {
        _grant(100 * U, block.timestamp + 1 days);
        assertEq(_agentPay(pharmacy, 18 * U), 0);
        assertEq(token.balanceOf(pharmacy), 18 * U);
        (uint256 budget, uint256 spent,,, bool active,) = vault.sessions(vm.addr(agentPk));
        assertEq(budget, 100 * U);
        assertEq(spent, 18 * U);
        assertTrue(active);
        assertEq(vault.instantSpent(), 18 * U); // counts toward the owner's instantCap
    }

    function test_Agent_UnbondedPayeeHeldNeverAutoReleases_OwnerApproves() public {
        _grant(100 * U, block.timestamp + 1 days);
        uint256 id = _agentPay(scammer, 30 * U);
        assertGt(id, 0);
        assertTrue(vault.pending(id).needsApproval);
        assertEq(token.balanceOf(scammer), 0);
        vm.warp(block.timestamp + 365 days); // far past any recall window
        vm.expectRevert(HoldfastVault.NeedsApproval.selector);
        vault.release(id);
        _approve(id);
        assertEq(token.balanceOf(scammer), 0); // approval starts the normal window, guardian can still cancel
        vm.expectRevert(HoldfastVault.TooEarly.selector);
        vault.release(id);
        vm.warp(block.timestamp + vault.recallWindow());
        vault.release(id);
        assertEq(token.balanceOf(scammer), 30 * U);
        assertEq(vault.held(), 0);
        assertEq(uint8(_status(id)), uint8(HoldfastVault.Status.Released));
    }

    function test_Agent_HeldCanBeRecalled_ApproveOnlyForAgentHolds() public {
        _grant(100 * U, block.timestamp + 1 days);
        uint256 id = _agentPay(scammer, 30 * U);
        vm.prank(owner);
        vault.recall(id, nonce++, "");
        assertEq(vault.held(), 0);
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.NotHeld.selector);
        vault.approve(id, nonce++, "");
        uint256 ownerHeld = _pay(scammer, 5 * U); // owner's own held payment can't be fast-tracked by approve
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.NotHeld.selector);
        vault.approve(ownerHeld, nonce++, "");
        // only the owner approves: the agent key can't
        uint256 id2 = _agentPay(scammer, 1 * U);
        uint256 n = nonce++;
        bytes32 digest = keccak256(
            abi.encodePacked("\x19\x01", vault.domainSeparator(), keccak256(abi.encode(vault.APPROVE_TYPEHASH(), id2, n)))
        );
        (uint8 v, bytes32 r, bytes32 s_) = vm.sign(agentPk, digest);
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.approve(id2, n, abi.encodePacked(r, s_, v));
    }

    function test_Agent_OverOwnerInstantCapHeld() public {
        _grant(2000 * U, block.timestamp + 1 days);
        _pay(haulage, 990 * U); // owner uses 990 of the 1000 cap
        uint256 id = _agentPay(haulage, 20 * U);
        assertTrue(vault.pending(id).needsApproval);
    }

    function test_Agent_BudgetAndExpiryEnforced() public {
        _grant(50 * U, block.timestamp + 1 hours);
        _agentPay(pharmacy, 40 * U);
        _expectAgentRevert(HoldfastVault.OverBudget.selector, pharmacy, 11 * U);
        _agentPay(scammer, 10 * U); // held payments use budget too
        _expectAgentRevert(HoldfastVault.OverBudget.selector, pharmacy, 1);
        _grant(50 * U, block.timestamp + 1 hours); // a fresh grant resets spend
        vm.warp(block.timestamp + 1 hours + 1);
        _expectAgentRevert(HoldfastVault.SessionExpired.selector, pharmacy, 1 * U);
        (,,,, bool active,) = vault.sessions(vm.addr(agentPk));
        assertFalse(active);
    }

    function test_Agent_RevokeStopsAgent() public {
        _expectAgentRevert(HoldfastVault.NoSession.selector, pharmacy, 1 * U); // never granted
        _grant(100 * U, block.timestamp + 1 days);
        _agentPay(pharmacy, 1 * U);
        _revoke();
        _expectAgentRevert(HoldfastVault.NoSession.selector, pharmacy, 1 * U);
    }

    function test_Agent_GuardianCancelAllKillsSessionsAndAgentHolds() public {
        _grant(100 * U, block.timestamp + 1 days);
        uint256 id = _agentPay(scammer, 30 * U);
        _guardianCancel(G0, G1);
        assertEq(uint8(_status(id)), uint8(HoldfastVault.Status.Cancelled));
        _expectAgentRevert(HoldfastVault.Frozen.selector, pharmacy, 1 * U);
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.Frozen.selector); // no new session while frozen
        vault.grantSession(vm.addr(agentPk), 1, block.timestamp + 1, _none(), nonce++, block.timestamp, "");
        _unfreeze(G1, G2);
        _expectAgentRevert(HoldfastVault.SessionCancelled.selector, pharmacy, 1 * U);
        (,,,, bool active,) = vault.sessions(vm.addr(agentPk));
        assertFalse(active);
    }

    function test_Agent_RescueKillsSessions() public {
        _grant(100 * U, block.timestamp + 1 days);
        vm.prank(owner);
        vault.rescue(nonce++, block.timestamp, "");
        _expectAgentRevert(HoldfastVault.SessionCancelled.selector, pharmacy, 1 * U);
    }

    function test_Agent_CannotActAsOwner() public {
        _grant(100 * U, block.timestamp + 1 days);
        address key = vm.addr(agentPk);
        // agent key signing an owner Pay
        HoldfastVault.Pay memory p = HoldfastVault.Pay(scammer, 1 * U, nonce++, block.timestamp + 1 hours);
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                vault.domainSeparator(),
                keccak256(abi.encode(vault.PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline))
            )
        );
        (uint8 v, bytes32 r, bytes32 s_) = vm.sign(agentPk, digest);
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.execute(p, abi.encodePacked(r, s_, v));
        // agent key sending owner calls directly
        vm.startPrank(key);
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.grantSession(key, 1e30, block.timestamp + 1 days, _none(), nonce++, block.timestamp, "");
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.revokeSession(key, nonce++, block.timestamp, "");
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.rescue(nonce++, block.timestamp, "");
        vm.stopPrank();
        // an owner signature is not a session signature (different type), and the owner can't be a session
        (HoldfastVault.SessionPay memory sp, bytes memory ownerSig) = _sessionPayIntent(ownerPk, pharmacy, 1 * U);
        vm.expectRevert(HoldfastVault.NoSession.selector);
        vault.executeSession(sp, ownerSig);
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.BadParams.selector);
        vault.grantSession(owner, 1, block.timestamp + 1, _none(), nonce++, block.timestamp, "");
    }

    function test_Agent_ReplayRefused() public {
        _grant(100 * U, block.timestamp + 1 days);
        (HoldfastVault.SessionPay memory p, bytes memory sig) = _sessionPayIntent(agentPk, pharmacy, 1 * U);
        vault.executeSession(p, sig);
        vm.expectRevert(HoldfastVault.NonceUsed.selector);
        vault.executeSession(p, sig);
    }

    // ---------- invoice fingerprint + session payee scope ----------

    function test_Agent_DuplicateInvoiceRefused_PaidOrHeld() public {
        _grant(100 * U, block.timestamp + 1 days);
        bytes32 bill = keccak256("Invoice #4501, Kestrel Haulage, 0.30");
        (HoldfastVault.SessionPay memory p, bytes memory sig) = _sessionPayIntent(agentPk, haulage, 1 * U, bill);
        vm.expectEmit(address(vault));
        emit HoldfastVault.AgentPaid(vm.addr(agentPk), haulage, 1 * U, bill);
        vault.executeSession(p, sig);
        assertTrue(vault.invoiceSeen(bill));
        // same bill again with a fresh nonce: refused, to the same payee or another
        (p, sig) = _sessionPayIntent(agentPk, haulage, 1 * U, bill);
        vm.expectRevert(HoldfastVault.DuplicateInvoice.selector);
        vault.executeSession(p, sig);
        (p, sig) = _sessionPayIntent(agentPk, scammer, 1 * U, bill);
        vm.expectRevert(HoldfastVault.DuplicateInvoice.selector);
        vault.executeSession(p, sig);
        // a different invoice for the same payee pays
        (p, sig) = _sessionPayIntent(agentPk, haulage, 1 * U, keccak256("Invoice #4502"));
        assertEq(vault.executeSession(p, sig), 0);
        assertEq(token.balanceOf(haulage), 2 * U);
        // a held invoice is recorded too, and stays recorded after the owner recalls it
        bytes32 scam = keccak256("URGENT: we changed banks");
        (p, sig) = _sessionPayIntent(agentPk, scammer, 1 * U, scam);
        vm.expectEmit(address(vault));
        emit HoldfastVault.AgentHeld(vault.nextId(), vm.addr(agentPk), scammer, 1 * U, scam);
        uint256 id = vault.executeSession(p, sig);
        vm.prank(owner);
        vault.recall(id, nonce++, "");
        (p, sig) = _sessionPayIntent(agentPk, scammer, 1 * U, scam);
        vm.expectRevert(HoldfastVault.DuplicateInvoice.selector);
        vault.executeSession(p, sig);
    }

    /// The bench gap: a fooled model pays a DIFFERENT bonded payee. Outside the session's list it is held.
    function test_Agent_BondedPayeeOutsideSessionListHeld() public {
        address northgate = makeAddr("northgate");
        _register(northgate, "Northgate Supply Co", 500 * U);
        address[] memory only = new address[](1);
        only[0] = pharmacy;
        _grant(100 * U, block.timestamp + 1 days, only);
        assertTrue(registry.isInstantEligible(northgate, 1 * U));
        uint256 id = _agentPay(northgate, 1 * U);
        assertGt(id, 0);
        assertTrue(vault.pending(id).needsApproval);
        assertEq(token.balanceOf(northgate), 0);
        assertTrue(vault.pending(_agentPay(haulage, 1 * U)).needsApproval); // bonded too, not listed
        assertEq(_agentPay(pharmacy, 1 * U), 0); // listed: instant
        assertEq(token.balanceOf(pharmacy), 1 * U);
        assertTrue(vault.sessionPayee(vm.addr(agentPk), pharmacy));
        assertFalse(vault.sessionPayee(vm.addr(agentPk), northgate));
        // a new grant replaces the list
        address[] memory other = new address[](1);
        other[0] = northgate;
        _grant(100 * U, block.timestamp + 1 days, other);
        assertTrue(vault.pending(_agentPay(pharmacy, 1 * U)).needsApproval);
        assertEq(_agentPay(northgate, 1 * U), 0);
    }

    function test_Agent_GrantSignatureBindsPayeeList() public {
        address key = vm.addr(agentPk);
        address[] memory signed = new address[](1);
        signed[0] = pharmacy;
        address[] memory tampered = new address[](2);
        (tampered[0], tampered[1]) = (pharmacy, scammer);
        uint256 n = nonce++;
        uint256 dl = block.timestamp + 1 hours;
        bytes memory sig = _grantSig(key, 100 * U, block.timestamp + 1 days, signed, n, dl);
        vm.prank(relayer);
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.grantSession(key, 100 * U, block.timestamp + 1 days, tampered, n, dl, sig);
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.BadParams.selector);
        vault.grantSession(key, 100 * U, block.timestamp + 1 days, new address[](17), nonce++, dl, "");
        vm.prank(relayer);
        vault.grantSession(key, 100 * U, block.timestamp + 1 days, signed, n, dl, sig);
        assertTrue(vault.sessionPayee(key, pharmacy));
        assertFalse(vault.sessionPayee(key, scammer));
    }

    // ---------- ERC-8004 link ----------

    function test_8004_LinkLiveAndWrongWallet() public {
        vm.prank(pharmacy);
        uint256 agentId = identity.register("data:application/json;base64,e30=");
        assertEq(agentId, 0); // id 0 is a real id, hence agentId+1 storage
        vm.prank(pharmacy);
        registry.linkAgent(agentId);
        (bool linked, uint256 got, bool live) = registry.agentOf(pharmacy);
        assertTrue(linked && live);
        assertEq(got, 0);

        vm.prank(haulage); // a stranger's agentId
        vm.expectRevert(PayeeBondRegistry.NotAgentWallet.selector);
        registry.linkAgent(agentId);
        vm.prank(scammer); // not a payee at all
        vm.expectRevert(PayeeBondRegistry.NotPayee.selector);
        registry.linkAgent(agentId);

        identity.setWallet(agentId, scammer);
        (linked,, live) = registry.agentOf(pharmacy);
        assertTrue(linked);
        assertFalse(live);
    }

    function test_8004_RotationClearsLink() public {
        vm.startPrank(haulage);
        registry.linkAgent(identity.register("x"));
        address next = makeAddr("haulage-new");
        registry.requestRotation(next);
        vm.warp(block.timestamp + 120);
        registry.executeRotation();
        vm.stopPrank();
        (bool linked,,) = registry.agentOf(next);
        assertFalse(linked);
    }

    function test_8004_NotInPaymentPath() public {
        // unlinked bonded payee still instant; a broken identity registry can't block payments
        vm.etch(address(identity), hex"fe");
        assertEq(_pay(pharmacy, 1 * U), 0);
        (bool linked,,) = registry.agentOf(pharmacy);
        assertFalse(linked);
    }

    // ---------- owner recovery (recovery secret + guardian, both hash-based) ----------

    uint256 newOwnerPk = 0xB0B;

    function _h(bytes32 s) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(s));
    }

    function _recoverSig(address newOwner, bytes32 nextS, bytes32 gSeed, bytes32 gNext)
        internal
        view
        returns (bytes32[256] memory sig, bytes32[256] memory other)
    {
        return LamportKey.sign(gSeed, vault.recoveryMessage(newOwner, _h(nextS), LamportKey.pkHash(gNext)));
    }

    function _recover(address newOwner, bytes32 s, bytes32 nextS, bytes32 gSeed, bytes32 gNext) internal {
        (bytes32[256] memory sig, bytes32[256] memory other) = _recoverSig(newOwner, nextS, gSeed, gNext);
        vm.prank(relayer);
        vault.recoverOwner(newOwner, s, _h(nextS), sig, other, LamportKey.pkHash(gNext));
    }

    function test_Recovery_HappyPath() public {
        address newOwner = vm.addr(newOwnerPk);
        uint256 id = _pay(scammer, 100 * U);
        _guardianCancel(G0, G1);
        _recover(newOwner, S0, S1, G1, G2);
        assertEq(vault.owner(), owner); // queued, not applied
        assertEq(vault.pendingRecovery().newOwner, newOwner);
        assertEq(vault.ownerRecoveryHash(), _h(S1)); // both one-time secrets rotated at once
        assertEq(vault.guardianPkHash(), LamportKey.pkHash(G2));
        vm.expectRevert(HoldfastVault.TooEarly.selector);
        vault.executeRecovery();

        // the old key can still rescue during the wait; that only pays the recovery address and doesn't stop recovery
        vm.prank(owner);
        vault.rescue(nonce++, block.timestamp, "");
        token.mint(address(vault), 50 * U);

        vm.warp(block.timestamp + vault.recallWindow());
        vault.executeRecovery();
        assertEq(vault.owner(), newOwner);
        assertFalse(vault.frozen());
        assertEq(vault.pendingRecovery().newOwner, address(0));
        assertEq(uint8(_status(id)), uint8(HoldfastVault.Status.Cancelled));

        // the new key signs under the same EIP-712 domain
        HoldfastVault.Pay memory p = HoldfastVault.Pay(pharmacy, 1 * U, nonce++, block.timestamp + 1 hours);
        vault.execute(p, _signWith(newOwnerPk, keccak256(abi.encode(vault.PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline))));
        assertEq(token.balanceOf(pharmacy), 1 * U);
        vm.expectRevert(HoldfastVault.NotHeld.selector);
        vault.executeRecovery();
    }

    function test_Recovery_WrongSecretRefused() public {
        _guardianCancel(G0, G1);
        (bytes32[256] memory sig, bytes32[256] memory other) = _recoverSig(scammer, S1, G1, G2);
        vm.expectRevert(HoldfastVault.BadRecovery.selector);
        vault.recoverOwner(scammer, keccak256("guess"), _h(S1), sig, other, LamportKey.pkHash(G2));
    }

    /// The owner-key thief (or whoever holds s) without the guardian's Lamport key can't recover.
    function test_Recovery_NeedsGuardianSignature() public {
        _guardianCancel(G0, G1);
        address newOwner = vm.addr(newOwnerPk);
        bytes32[256] memory empty;
        vm.expectRevert(HoldfastVault.BadGuardianSig.selector);
        vault.recoverOwner(newOwner, S0, _h(S1), empty, empty, LamportKey.pkHash(G2));
        (bytes32[256] memory sig, bytes32[256] memory other) = _recoverSig(newOwner, S1, keccak256("attacker"), G2);
        vm.expectRevert(HoldfastVault.BadGuardianSig.selector);
        vault.recoverOwner(newOwner, S0, _h(S1), sig, other, LamportKey.pkHash(G2));
        // a CANCEL_ALL or UNFREEZE signature is not a recovery signature
        (sig, other) = LamportKey.sign(G1, vault.guardianMessage("UNFREEZE", LamportKey.pkHash(G2)));
        vm.expectRevert(HoldfastVault.BadGuardianSig.selector);
        vault.recoverOwner(newOwner, S0, _h(S1), sig, other, LamportKey.pkHash(G2));
        assertEq(vault.owner(), owner);
    }

    function test_Recovery_OnlyWhileFrozen() public {
        (bytes32[256] memory sig, bytes32[256] memory other) = _recoverSig(vm.addr(newOwnerPk), S1, G0, G1);
        vm.expectRevert(HoldfastVault.NotFrozen.selector);
        vault.recoverOwner(vm.addr(newOwnerPk), S0, _h(S1), sig, other, LamportKey.pkHash(G1));
    }

    /// Someone copies s and the guardian signature from the mempool and swaps in their own newOwner (or next hash).
    function test_Recovery_FrontRunCannotChangeNewOwner() public {
        _guardianCancel(G0, G1);
        address newOwner = vm.addr(newOwnerPk);
        (bytes32[256] memory sig, bytes32[256] memory other) = _recoverSig(newOwner, S1, G1, G2);
        vm.prank(scammer);
        vm.expectRevert(HoldfastVault.BadGuardianSig.selector);
        vault.recoverOwner(scammer, S0, _h(S1), sig, other, LamportKey.pkHash(G2));
        vm.prank(scammer);
        vm.expectRevert(HoldfastVault.BadGuardianSig.selector);
        vault.recoverOwner(newOwner, S0, _h(S2), sig, other, LamportKey.pkHash(G2));
        vault.recoverOwner(newOwner, S0, _h(S1), sig, other, LamportKey.pkHash(G2));
        assertEq(vault.pendingRecovery().newOwner, newOwner);
    }

    function test_Recovery_OldOwnerSignaturesDieAfterRecovery() public {
        (HoldfastVault.Pay memory p, bytes memory sig) = _payIntent(scammer, 1 * U); // signed before, sent after
        _guardianCancel(G0, G1);
        _recover(vm.addr(newOwnerPk), S0, S1, G1, G2);
        vm.warp(block.timestamp + vault.recallWindow());
        vault.executeRecovery();
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.execute(p, sig);
        vm.prank(owner);
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.rescue(nonce++, block.timestamp, "");
        (p, sig) = _payIntent(scammer, 1 * U);
        vm.expectRevert(HoldfastVault.BadSignature.selector);
        vault.execute(p, sig);
    }

    /// A recovery the real owner didn't ask for (s leaked, guardian tricked into signing): the guardian's next
    /// cancel-all during the wait kills it, and the leaked s is already spent.
    function test_Recovery_GuardianCancelAllKillsQueuedRecovery() public {
        _guardianCancel(G0, G1);
        _recover(scammer, S0, S1, G1, G2);
        _guardianCancel(G2, G0);
        assertEq(vault.pendingRecovery().newOwner, address(0));
        vm.warp(block.timestamp + 1 days);
        vm.expectRevert(HoldfastVault.NotHeld.selector);
        vault.executeRecovery();
        assertEq(vault.owner(), owner);
        assertTrue(vault.frozen());
    }

    function test_Recovery_SecretIsOneTime() public {
        _guardianCancel(G0, G1);
        _recover(vm.addr(newOwnerPk), S0, S1, G1, G2);
        // s is public now: replaying it fails even with a fresh guardian signature
        (bytes32[256] memory sig, bytes32[256] memory other) = _recoverSig(scammer, S2, G2, G0);
        vm.expectRevert(HoldfastVault.BadRecovery.selector);
        vault.recoverOwner(scammer, S0, _h(S2), sig, other, LamportKey.pkHash(G0));
        // the next hash must be new and non-zero
        (sig, other) = _recoverSig(scammer, S1, G2, G0);
        vm.expectRevert(HoldfastVault.BadParams.selector);
        vault.recoverOwner(scammer, S1, _h(S1), sig, other, LamportKey.pkHash(G0));
        vm.expectRevert(HoldfastVault.BadParams.selector);
        vault.recoverOwner(scammer, S1, bytes32(0), sig, other, LamportKey.pkHash(G0));
    }
}
