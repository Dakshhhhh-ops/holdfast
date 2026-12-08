// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// Local stand-in for the ERC-8004 Identity Registry (tests, anvil). agentWallet starts as the registrant, ids from 0.
contract MockIdentity8004 {
    uint256 public nextId;
    mapping(uint256 => address) internal _wallet;
    mapping(uint256 => string) public tokenURI;

    event Registered(uint256 indexed agentId, string agentURI, address indexed owner);

    function register(string calldata agentURI) external returns (uint256 agentId) {
        agentId = nextId++;
        _wallet[agentId] = msg.sender;
        tokenURI[agentId] = agentURI;
        emit Registered(agentId, agentURI, msg.sender);
    }

    /// Test hook: no signature check, unlike the real setAgentWallet.
    function setWallet(uint256 agentId, address wallet) external {
        _wallet[agentId] = wallet;
    }

    function getAgentWallet(uint256 agentId) external view returns (address) {
        return _wallet[agentId];
    }
}
