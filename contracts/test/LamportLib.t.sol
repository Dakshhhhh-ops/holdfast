// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {LamportLib} from "../src/LamportLib.sol";
import {LamportKey} from "./LamportKey.sol";

contract LamportHarness {
    function verify(bytes32 m, bytes32[256] calldata sig, bytes32[256] calldata other, bytes32 pkHash)
        external
        pure
        returns (bool)
    {
        return LamportLib.verify(m, sig, other, pkHash);
    }
}

contract LamportLibTest is Test {
    LamportHarness h = new LamportHarness();
    bytes32 constant SEED = keccak256("holdfast-test-seed");

    function test_ValidSignatureVerifies() public view {
        bytes32 m = keccak256("hello");
        (bytes32[256] memory sig, bytes32[256] memory other) = LamportKey.sign(SEED, m);
        assertTrue(h.verify(m, sig, other, LamportKey.pkHash(SEED)));
    }

    function test_WrongMessageFails() public view {
        (bytes32[256] memory sig, bytes32[256] memory other) = LamportKey.sign(SEED, keccak256("hello"));
        assertFalse(h.verify(keccak256("hellp"), sig, other, LamportKey.pkHash(SEED)));
    }

    function test_TamperedSigFails() public view {
        bytes32 m = keccak256("hello");
        (bytes32[256] memory sig, bytes32[256] memory other) = LamportKey.sign(SEED, m);
        sig[17] = bytes32(uint256(sig[17]) ^ 1);
        assertFalse(h.verify(m, sig, other, LamportKey.pkHash(SEED)));
    }

    function test_ZeroPkHashNeverVerifies() public view {
        bytes32 m = keccak256("hello");
        (bytes32[256] memory sig, bytes32[256] memory other) = LamportKey.sign(SEED, m);
        assertFalse(h.verify(m, sig, other, bytes32(0)));
    }

    /// Writes the cross-language vector checked by test/lamport-vector.mjs.
    function test_WriteVector() public {
        address vault = address(0x00000000000000000000000000000000000000AA);
        uint256 nonce = 0;
        bytes32 nextPkHash = LamportKey.pkHash(keccak256("next"));
        uint256 chainId = 31337;
        bytes32 m = keccak256(abi.encode(chainId, vault, nonce, "CANCEL_ALL", nextPkHash));
        (bytes32[256] memory sig, bytes32[256] memory other) = LamportKey.sign(SEED, m);
        bytes32 pkHash = LamportKey.pkHash(SEED);
        assertTrue(h.verify(m, sig, other, pkHash));

        string memory o = "v";
        vm.serializeBytes32(o, "seed", SEED);
        vm.serializeUint(o, "chainId", chainId);
        vm.serializeAddress(o, "vault", vault);
        vm.serializeUint(o, "guardianNonce", nonce);
        vm.serializeBytes32(o, "nextPkHash", nextPkHash);
        vm.serializeBytes32(o, "message", m);
        vm.serializeBytes32(o, "sigHash", keccak256(abi.encodePacked(sig)));
        vm.serializeBytes32(o, "otherHash", keccak256(abi.encodePacked(other)));
        string memory json = vm.serializeBytes32(o, "pkHash", pkHash);
        vm.writeJson(json, "./test/vectors.json");
    }
}
