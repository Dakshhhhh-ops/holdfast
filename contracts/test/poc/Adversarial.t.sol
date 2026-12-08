// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console} from "forge-std/Test.sol";
import {MockTUSD8} from "../../src/MockTUSD8.sol";
import {PayeeBondRegistry, IERC8004Identity} from "../../src/PayeeBondRegistry.sol";
import {HoldfastVault} from "../../src/HoldfastVault.sol";
import {HoldfastFactory} from "../../src/HoldfastFactory.sol";
import {LamportKey} from "../LamportKey.sol";

/// Security-review PoCs, kept as regression tests: each test now asserts the attack FAILS.
/// Exception: test_poc_instantCapDoubledAtPeriodBoundary still passes; that edge is documented in README limits.
contract AdversarialPoC is Test {
    uint256 constant U = 1e6;
    bytes32 constant G0 = keccak256("guardian-0");

    MockTUSD8 token;
    PayeeBondRegistry registry;
    HoldfastFactory factory;
    HoldfastVault vault;

    uint256 ownerPk = 0xA11CE;
    address owner;
    address arbiter = makeAddr("arbiter");
    address relayer = makeAddr("relayer");
    address haulage = makeAddr("haulage");
    address recovery = makeAddr("recovery");
    uint256 nonce;

    function setUp() public {
        vm.warp(1_800_000_000);
        owner = vm.addr(ownerPk);
        token = new MockTUSD8();
        registry = new PayeeBondRegistry(token, arbiter, 120, 300, 30 days, IERC8004Identity(address(0)));
        factory = new HoldfastFactory(token, registry);
        vm.prank(owner);
        vault = HoldfastVault(factory.createVault(owner, 1000 * U, 600, LamportKey.pkHash(G0), recovery, bytes32(0)));
        registry.setVault(address(vault), true);
        token.mint(address(vault), 100_000 * U);
        _register(haulage, "Kestrel Haulage", 2000 * U);
    }

    function _register(address who, string memory name, uint256 bond) internal {
        token.mint(who, bond);
        vm.startPrank(who);
        token.approve(address(registry), bond);
        registry.register(name, bond);
        vm.stopPrank();
    }

    function _sign(HoldfastVault v, uint256 pk, bytes32 structHash) internal view returns (bytes memory) {
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", v.domainSeparator(), structHash));
        (uint8 r8, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, r8);
    }

    function _pay(HoldfastVault v, uint256 pk, address to, uint256 amount) internal returns (uint256) {
        HoldfastVault.Pay memory p = HoldfastVault.Pay(to, amount, nonce++, block.timestamp + 1 hours);
        bytes memory sig = _sign(v, pk, keccak256(abi.encode(v.PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline)));
        vm.prank(relayer);
        return v.execute(p, sig);
    }

    // ---- (d) lookalike names: ASCII and invisible-byte bypasses of normalize() ----
    function _refused(string memory name, bytes4 err) internal {
        address who = makeAddr(name);
        token.mint(who, 1);
        vm.startPrank(who);
        token.approve(address(registry), 1);
        vm.expectRevert(err);
        registry.register(name, 1);
        vm.stopPrank();
    }

    function test_poc_lookalikeNamesRefused() public {
        _refused("KestreI Haulage", PayeeBondRegistry.NameTaken.selector); // capital I folds to l
        _refused("Kestrel\xe2\x80\x8bHaulage", PayeeBondRegistry.BadName.selector); // U+200B zero-width space
        _refused("Kestrel Haulage,", PayeeBondRegistry.BadName.selector); // trailing punctuation
        _refused(unicode"Kеstrel Haulage", PayeeBondRegistry.BadName.selector); // Cyrillic e: non-ASCII refused
        assertEq(registry.normalize("KestreI Haulage"), registry.normalize("Kestrel Haulage"));
        assertEq(registry.normalize("Modern Wares"), registry.normalize("rnodern VVares")); // rn->m, vv->w
    }

    // ---- (c) bucket-boundary: 2x bond of instant inflow inside one 30-day span ----
    function test_poc_capacityTwiceBondWithinWindowHeld() public {
        uint256 bond = 500 * U;
        address p = makeAddr("pharmacy");
        _register(p, "Kestrel Pharmacy", bond);
        uint256 L = 30 days / 30;
        // instantCap per vault would mask this, so use a vault with a big cap
        vm.prank(owner);
        HoldfastVault v = HoldfastVault(factory.createVault(owner, type(uint128).max, 600, LamportKey.pkHash(G0), recovery, bytes32(0)));
        registry.setVault(address(v), true);
        token.mint(address(v), 10_000 * U);

        uint256 t1 = (block.timestamp / L + 1) * L - 1; // last second of a bucket
        vm.warp(t1);
        assertEq(_pay(v, ownerPk, p, bond), 0, "first bond-sized payment instant");
        vm.warp((t1 / L + 30) * L); // 29 days + 1 second later
        assertLt(block.timestamp - t1, 30 days);
        assertGt(_pay(v, ownerPk, p, bond), 0, "second bond-sized payment within 30 days is held");
        assertEq(token.balanceOf(p), bond);
    }

    // ---- (a) vault instantCap is per calendar period: 2x cap in 2 seconds with a stolen key ----
    function test_poc_instantCapDoubledAtPeriodBoundary() public {
        uint256 P = vault.PERIOD();
        vm.warp((block.timestamp / P + 1) * P - 1);
        assertEq(_pay(vault, ownerPk, haulage, 1000 * U), 0);
        vm.warp(block.timestamp + 1);
        assertEq(_pay(vault, ownerPk, haulage, 1000 * U), 0);
        assertEq(token.balanceOf(haulage), 2000 * U); // 2x instantCap within 1 second
    }

    // ---- settings: unbounded "tightening" of recallWindow bricks the held lane and all loosening ----
    function test_poc_recallWindowOverflowRefused() public {
        HoldfastVault.Settings memory s =
            HoldfastVault.Settings(1000 * U, type(uint256).max, vault.guardianPkHash(), recovery, nonce++, block.timestamp + 1 hours);
        bytes memory sig = _sign(
            vault,
            ownerPk,
            keccak256(abi.encode(vault.SETTINGS_TYPEHASH(), s.instantCap, s.recallWindow, s.guardianPkHash, s.recoveryAddress, s.nonce, s.deadline))
        );
        vm.expectRevert(HoldfastVault.BadParams.selector);
        vault.updateSettings(s, sig);
        assertEq(vault.recallWindow(), 600);

        vm.prank(owner);
        vm.expectRevert(HoldfastVault.BadParams.selector);
        factory.createVault(owner, 0, 91 days, bytes32(0), recovery, bytes32(0));
    }

    // ---- Lamport: contract accepts nextPkHash == current key, i.e. a one-time key reused ----
    function test_poc_guardianKeyReuseRefused() public {
        bytes32 same = LamportKey.pkHash(G0);
        (bytes32[256] memory sig, bytes32[256] memory other) = LamportKey.sign(G0, vault.guardianMessage("CANCEL_ALL", same));
        vm.expectRevert(HoldfastVault.BadParams.selector);
        vault.guardianCancelAll(sig, other, same);
    }

    // ---- (f) relayer gas faucet: a stranger can't make a vault "for" someone else, and a self-made vault
    // isn't registry-authorized, so the relayer (which serves only registry.vaults(v) == true) won't pay for it.
    function test_poc_relayerFaucetVaultRefused() public {
        address atk = vm.addr(0xBAD);
        vm.prank(atk);
        vm.expectRevert(HoldfastFactory.NotOwner.selector);
        factory.createVault(owner, 0, 1, bytes32(0), atk, bytes32(0));
        vm.prank(atk);
        HoldfastVault v = HoldfastVault(factory.createVault(atk, 0, 1, bytes32(0), atk, bytes32(0)));
        assertTrue(factory.isVault(address(v)));
        assertFalse(registry.vaults(address(v)));
    }
}
