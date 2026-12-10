// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// ERC-4337 v0.7 packed user operation (EntryPoint 0x0000000071727De22E5E9d8BAf0edAc6f37da032).
struct PackedUserOperation {
    address sender;
    uint256 nonce;
    bytes initCode;
    bytes callData;
    bytes32 accountGasLimits;
    uint256 preVerificationGas;
    bytes32 gasFees;
    bytes paymasterAndData;
    bytes signature;
}

/// The relayer's smart account. The relayer key signs each user operation; the EntryPoint calls execute(),
/// which forwards the unchanged vault calldata. The vault checks its own EIP-712 signatures, so this account
/// adds a submit path, not a new authority. Not part of the vault contracts.
contract RelayAccount {
    address public immutable owner;
    address public immutable entryPoint;

    error NotAllowed();

    constructor(address owner_, address entryPoint_) {
        owner = owner_;
        entryPoint = entryPoint_;
    }

    receive() external payable {}

    /// Returns 0 when the relayer key signed userOpHash (EIP-191 personal sign), 1 (SIG_VALIDATION_FAILED) otherwise.
    function validateUserOp(PackedUserOperation calldata op, bytes32 userOpHash, uint256 missingAccountFunds)
        external
        returns (uint256 validationData)
    {
        if (msg.sender != entryPoint) revert NotAllowed();
        validationData = _signer(keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", userOpHash)), op.signature) == owner ? 0 : 1;
        if (missingAccountFunds != 0) {
            (bool ok,) = payable(msg.sender).call{value: missingAccountFunds}("");
            ok; // the EntryPoint checks the deposit itself
        }
    }

    /// EntryPoint (a user operation) or the owner directly (e.g. to withdraw tQDAY: execute(owner, balance, "")).
    function execute(address to, uint256 value, bytes calldata data) external {
        if (msg.sender != entryPoint && msg.sender != owner) revert NotAllowed();
        (bool ok, bytes memory ret) = to.call{value: value}(data);
        if (!ok) assembly { revert(add(ret, 32), mload(ret)) } // bubble the vault's custom error up
    }

    function _signer(bytes32 h, bytes calldata sig) private pure returns (address) {
        if (sig.length != 65) return address(0);
        bytes32 r = bytes32(sig[0:32]);
        bytes32 s = bytes32(sig[32:64]);
        uint8 v = uint8(sig[64]);
        // upper half of s is malleable; refuse it
        if (uint256(s) > 0x7FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF5D576E7357A4501DDFE92F46681B20A0) return address(0);
        return ecrecover(h, v, r, s);
    }
}
