// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Lamport one-time signature over a 256-bit message.
/// Bit i of m is read MSB-first: bit(i) = (uint256(m) >> (255 - i)) & 1.
/// sk[i][b] secret, pk[i][b] = keccak256(sk[i][b]); pkHash = keccak256(pk[0][0], pk[0][1], ..., pk[255][0], pk[255][1]).
/// Signature: sig[i] = sk[i][bit(i)], other[i] = pk[i][1 - bit(i)].
library LamportLib {
    function pkHashFrom(bytes32 m, bytes32[256] calldata sig, bytes32[256] calldata other)
        internal
        pure
        returns (bytes32)
    {
        bytes32[512] memory leaves;
        uint256 bits = uint256(m);
        for (uint256 i; i < 256; ++i) {
            bytes32 revealed = keccak256(abi.encodePacked(sig[i]));
            if ((bits >> (255 - i)) & 1 == 1) {
                leaves[2 * i] = other[i];
                leaves[2 * i + 1] = revealed;
            } else {
                leaves[2 * i] = revealed;
                leaves[2 * i + 1] = other[i];
            }
        }
        return keccak256(abi.encodePacked(leaves));
    }

    function verify(bytes32 m, bytes32[256] calldata sig, bytes32[256] calldata other, bytes32 pkHash)
        internal
        pure
        returns (bool)
    {
        return pkHash != bytes32(0) && pkHashFrom(m, sig, other) == pkHash;
    }
}
