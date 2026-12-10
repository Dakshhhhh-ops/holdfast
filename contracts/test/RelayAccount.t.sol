// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {RelayAccount, PackedUserOperation} from "../aa/RelayAccount.sol";

contract Target {
    error Nope();
    uint256 public hits;
    function hit() external { hits++; }
    function fail() external pure { revert Nope(); }
}

contract RelayAccountTest is Test {
    address constant EP = 0x0000000071727De22E5E9d8BAf0edAc6f37da032;
    uint256 ownerPk = 0xA11CE;
    RelayAccount acct;
    Target target;

    function setUp() public {
        acct = new RelayAccount(vm.addr(ownerPk), EP);
        target = new Target();
        vm.deal(address(acct), 1 ether);
    }

    function _op(bytes memory sig) internal view returns (PackedUserOperation memory op) {
        op.sender = address(acct);
        op.signature = sig;
    }

    function _sign(uint256 pk, bytes32 h) internal pure returns (bytes memory) {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", h)));
        return abi.encodePacked(r, s, v);
    }

    function test_validate_ownerSignature_returnsZero_andPaysPrefund() public {
        bytes32 h = keccak256("op");
        vm.prank(EP);
        assertEq(acct.validateUserOp(_op(_sign(ownerPk, h)), h, 0.01 ether), 0);
        assertEq(EP.balance, 0.01 ether);
    }

    function test_validate_wrongSigner_or_badLength_returnsOne() public {
        bytes32 h = keccak256("op");
        vm.startPrank(EP);
        assertEq(acct.validateUserOp(_op(_sign(0xB0B, h)), h, 0), 1);
        assertEq(acct.validateUserOp(_op(hex"1234"), h, 0), 1);
        assertEq(acct.validateUserOp(_op(_sign(ownerPk, keccak256("other"))), h, 0), 1);
    }

    function test_validate_onlyEntryPoint() public {
        vm.expectRevert(RelayAccount.NotAllowed.selector);
        acct.validateUserOp(_op(""), bytes32(0), 0);
    }

    function test_execute_fromEntryPointOrOwner_only() public {
        vm.prank(EP);
        acct.execute(address(target), 0, abi.encodeCall(Target.hit, ()));
        vm.prank(vm.addr(ownerPk));
        acct.execute(address(target), 0, abi.encodeCall(Target.hit, ()));
        assertEq(target.hits(), 2);
        vm.prank(address(0xBAD));
        vm.expectRevert(RelayAccount.NotAllowed.selector);
        acct.execute(address(target), 0, abi.encodeCall(Target.hit, ()));
    }

    function test_execute_bubblesCustomError() public {
        vm.prank(EP);
        vm.expectRevert(Target.Nope.selector);
        acct.execute(address(target), 0, abi.encodeCall(Target.fail, ()));
    }
}
