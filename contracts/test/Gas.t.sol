// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console} from "forge-std/Test.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {PayeeBondRegistry, IERC8004Identity} from "../src/PayeeBondRegistry.sol";
import {MockIdentity8004} from "../src/MockIdentity8004.sol";
import {HoldfastVault} from "../src/HoldfastVault.sol";
import {HoldfastFactory} from "../src/HoldfastFactory.sol";
import {LamportKey} from "./LamportKey.sol";

/// Gas figures quoted in the README. Run: forge test --match-contract GasTest -vv
/// Execution gas is measured around the external call, so it excludes the 21,000 base cost and calldata.
contract GasTest is Test {
    uint256 constant U = 1e6;
    bytes32 constant G0 = keccak256("guardian-0");
    bytes32 constant G1 = keccak256("guardian-1");

    MockTUSD8 token;
    PayeeBondRegistry registry;
    HoldfastVault vault;
    uint256 ownerPk = 0xA11CE;
    address owner;
    address pharmacy = makeAddr("pharmacy");
    address scammer = makeAddr("scammer");
    uint256 nonce;

    function setUp() public {
        vm.warp(1_800_000_000);
        owner = vm.addr(ownerPk);
        token = new MockTUSD8();
        registry = new PayeeBondRegistry(
            token, makeAddr("arbiter"), 120, 30 days, 30 days, IERC8004Identity(address(new MockIdentity8004()))
        );
        HoldfastFactory factory = new HoldfastFactory(token, registry);
        vm.prank(owner);
        vault = HoldfastVault(
            factory.createVault(
                owner, 1000 * U, 600, LamportKey.pkHash(G0), makeAddr("recovery"), keccak256("owner-recovery-0")
            )
        );
        registry.setVault(address(vault), true);
        token.mint(owner, 5000 * U);
        vm.startPrank(owner);
        token.approve(address(vault), type(uint256).max);
        vault.deposit(5000 * U);
        vm.stopPrank();

        token.mint(pharmacy, 500 * U);
        vm.startPrank(pharmacy);
        token.approve(address(registry), 500 * U);
        registry.register("Kestrel Pharmacy", 500 * U);
        vm.stopPrank();
    }

    function _payGas(address to, uint256 amount) internal returns (uint256 used) {
        HoldfastVault.Pay memory p = HoldfastVault.Pay(to, amount, nonce++, block.timestamp + 1 hours);
        bytes32 digest = keccak256(
            abi.encodePacked(
                "\x19\x01",
                vault.domainSeparator(),
                keccak256(abi.encode(vault.PAY_TYPEHASH(), p.to, p.amount, p.nonce, p.deadline))
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(ownerPk, digest);
        bytes memory sig = abi.encodePacked(r, s, v);
        used = gasleft();
        vault.execute(p, sig);
        used -= gasleft();
    }

    /// Queues `n` held payments with the owner key (the Q-Day attacker), then measures one guardian cancel.
    function _cancelAllGas(uint256 n) internal returns (uint256 used) {
        this.queue(n); // separate call frame, so the test's own memory growth doesn't leak into the measurement
        bytes32 next = LamportKey.pkHash(G1);
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(G0, vault.guardianMessage("CANCEL_ALL", next));
        used = gasleft();
        vault.guardianCancelAll(sig, other, next);
        used -= gasleft();
        assertTrue(vault.frozen());
        assertEq(vault.held(), 0);
        assertEq(uint8(vault.pending(n).status), uint8(HoldfastVault.Status.Cancelled));
    }

    function queue(uint256 n) external {
        for (uint256 i; i < n; ++i) {
            _payGas(scammer, 1 * U);
        }
    }

    function test_Gas_CancelAll_1() public {
        emit log_named_uint("guardianCancelAll, 1 held, execution gas", _cancelAllGas(1));
    }

    function test_Gas_CancelAll_100() public {
        emit log_named_uint("guardianCancelAll, 100 held, execution gas", _cancelAllGas(100));
    }

    function test_Gas_CancelAll_1000() public {
        uint256 used = _cancelAllGas(1000);
        emit log_named_uint("guardianCancelAll, 1000 held, execution gas", used);
        assertLt(used, 1_000_000);
    }

    function test_Gas_LamportCancelCalldata() public view {
        bytes32 next = LamportKey.pkHash(G1);
        (bytes32[256] memory sig, bytes32[256] memory other) =
            LamportKey.sign(G0, vault.guardianMessage("CANCEL_ALL", next));
        bytes memory data = abi.encodeCall(vault.guardianCancelAll, (sig, other, next));
        uint256 zeros;
        for (uint256 i; i < data.length; ++i) {
            if (data[i] == 0) ++zeros;
        }
        uint256 cdGas = 16 * (data.length - zeros) + 4 * zeros;
        console.log("guardianCancelAll calldata bytes", data.length);
        console.log("  zero bytes", zeros);
        console.log("  calldata gas (16 per non-zero, 4 per zero byte)", cdGas);
        assertEq(data.length, 4 + 513 * 32);
    }

    function test_Gas_InstantPayment() public {
        uint256 used = _payGas(pharmacy, 18 * U);
        assertEq(token.balanceOf(pharmacy), 18 * U);
        emit log_named_uint("execute, instant payment to a bonded payee, execution gas", used);
    }

    function test_Gas_HeldPayment() public {
        uint256 used = _payGas(scammer, 18 * U);
        assertEq(vault.held(), 18 * U);
        emit log_named_uint("execute, held payment to an unverified payee, execution gas", used);
    }
}
