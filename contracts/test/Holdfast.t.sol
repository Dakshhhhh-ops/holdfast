// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {PayeeBondRegistry} from "../src/PayeeBondRegistry.sol";
import {HoldfastVault} from "../src/HoldfastVault.sol";
import {HoldfastFactory} from "../src/HoldfastFactory.sol";
import {LamportKey} from "./LamportKey.sol";

contract HoldfastTest is Test {
    uint256 constant U = 1e6; // 6 decimals
    bytes32 constant G0 = keccak256("guardian-0");
    bytes32 constant G1 = keccak256("guardian-1");
    bytes32 constant G2 = keccak256("guardian-2");

    MockTUSD8 token;
    PayeeBondRegistry registry;
    HoldfastFactory factory;
    HoldfastVault vault;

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
        registry = new PayeeBondRegistry(token, arbiter, 120, 300, 30 days);
        factory = new HoldfastFactory(token, registry);
        vm.prank(owner);
        vault = HoldfastVault(factory.createVault(owner, 1000 * U, 600, LamportKey.pkHash(G0), recovery));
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
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", vault.domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerPk, digest);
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
        vm.warp(block.timestamp + 300);
        vm.prank(pharmacy);
        registry.completeUnbond();
        assertEq(token.balanceOf(pharmacy), 500 * U);

        vm.prank(arbiter);
        registry.setCustodial(haulage, true);
        assertFalse(registry.isInstantEligible(haulage, 1));
    }

    function test_SlashArbiterOnly() public {
        vm.expectRevert(PayeeBondRegistry.NotArbiter.selector);
        registry.slash(haulage, scammer, 1);
        vm.prank(arbiter);
        registry.slash(haulage, arbiter, 300 * U);
        assertEq(token.balanceOf(arbiter), 300 * U);
        assertEq(registry.instantCapacity(haulage), 1700 * U);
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
        factory.createVault(owner, 0, 90 days + 1, bytes32(0), recovery);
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
        HoldfastVault other = HoldfastVault(factory.createVault(owner, 1000 * U, 600, bytes32(0), recovery));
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
}
