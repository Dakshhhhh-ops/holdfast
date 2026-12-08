// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {HoldfastVault} from "./HoldfastVault.sol";
import {PayeeBondRegistry} from "./PayeeBondRegistry.sol";

contract HoldfastFactory {
    IERC20 public immutable token;
    PayeeBondRegistry public immutable registry;
    mapping(address => address) public vaultOf; // latest vault per owner
    mapping(address => bool) public isVault;

    error NotOwner();

    event VaultCreated(address indexed owner, address vault, address recoveryAddress);

    constructor(IERC20 token_, PayeeBondRegistry registry_) {
        token = token_;
        registry = registry_;
    }

    function createVault(
        address owner,
        uint256 instantCap,
        uint256 recallWindow,
        bytes32 guardianPkHash,
        address recoveryAddress,
        bytes32 ownerRecoveryHash
    ) external returns (address vault) {
        // only the owner can create its own vault, so the relayer's vault check can't be farmed by strangers
        if (msg.sender != owner) revert NotOwner();
        vault = address(
            new HoldfastVault(
                owner, token, registry, instantCap, recallWindow, guardianPkHash, recoveryAddress, ownerRecoveryHash
            )
        );
        vaultOf[owner] = vault;
        isVault[vault] = true;
        emit VaultCreated(owner, vault, recoveryAddress);
    }
}
