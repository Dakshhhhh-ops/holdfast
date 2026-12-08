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
        address recoveryAddress
    ) external returns (address vault) {
        vault = address(
            new HoldfastVault(owner, token, registry, instantCap, recallWindow, guardianPkHash, recoveryAddress)
        );
        vaultOf[owner] = vault;
        isVault[vault] = true;
        emit VaultCreated(owner, vault, recoveryAddress);
    }
}
