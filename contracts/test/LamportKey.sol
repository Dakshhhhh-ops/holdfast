// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Deterministic Lamport keys for tests: sk[i][b] = keccak256(abi.encode(seed, i, b)), pk = keccak256(sk).
library LamportKey {
    function sk(bytes32 seed, uint256 i, uint256 b) internal pure returns (bytes32) {
        return keccak256(abi.encode(seed, i, b));
    }

    function pk(bytes32 seed, uint256 i, uint256 b) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(sk(seed, i, b)));
    }

    function pkHash(bytes32 seed) internal pure returns (bytes32) {
        bytes32[512] memory leaves;
        for (uint256 i; i < 256; ++i) {
            leaves[2 * i] = pk(seed, i, 0);
            leaves[2 * i + 1] = pk(seed, i, 1);
        }
        return keccak256(abi.encodePacked(leaves));
    }

    function sign(bytes32 seed, bytes32 m) internal pure returns (bytes32[256] memory sig, bytes32[256] memory other) {
        for (uint256 i; i < 256; ++i) {
            uint256 bit = (uint256(m) >> (255 - i)) & 1;
            sig[i] = sk(seed, i, bit);
            other[i] = pk(seed, i, 1 - bit);
        }
    }
}
