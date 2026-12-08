// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {PayeeBondRegistry} from "../src/PayeeBondRegistry.sol";
import {HoldfastFactory} from "../src/HoldfastFactory.sol";
import {HoldfastVault} from "../src/HoldfastVault.sol";

/// Reads ./deployments.json (from Deploy). Registers the two demo payees, creates and authorizes the demo
/// vault, deposits funds, and writes the vault address back to ./deployments.json.
/// env: DEPLOYER_KEY (registry owner), PHARMACY_KEY, HAULAGE_KEY, OWNER_ADDR (vault signer), RECOVERY_ADDR required;
///      GUARDIAN_PK_HASH, INSTANT_CAP, RECALL_WINDOW, DEPOSIT, PHARMACY_BOND, HAULAGE_BOND, GAS_DROP optional.
/// With a real tUSD8 (mockToken=false) the payees and deployer must already hold tUSD8.
contract Seed is Script {
    uint256 constant U = 1e6;

    function run() external {
        string memory d = vm.readFile("./deployments.json");
        MockTUSD8 token = MockTUSD8(vm.parseJsonAddress(d, ".tUSD8"));
        bool mock = vm.parseJsonBool(d, ".mockToken");
        PayeeBondRegistry registry = PayeeBondRegistry(vm.parseJsonAddress(d, ".registry"));
        HoldfastFactory factory = HoldfastFactory(vm.parseJsonAddress(d, ".factory"));

        uint256 deployerPk = vm.envUint("DEPLOYER_KEY");
        // tiny defaults: the real tUSD8 faucet gives only 5 tUSD8
        uint256 deposit = vm.envOr("DEPOSIT", uint256(2_500_000)); // 2.5 tUSD8
        uint256 pharmacyBond = vm.envOr("PHARMACY_BOND", 1 * U);
        uint256 haulageBond = vm.envOr("HAULAGE_BOND", 1 * U);
        uint256 gasDrop = vm.envOr("GAS_DROP", uint256(0));
        uint256 pharmacyPk = vm.envUint("PHARMACY_KEY");
        uint256 haulagePk = vm.envUint("HAULAGE_KEY");

        vm.startBroadcast(deployerPk);
        _fund(token, mock, vm.addr(pharmacyPk), pharmacyBond, gasDrop);
        _fund(token, mock, vm.addr(haulagePk), haulageBond, gasDrop);
        if (mock) token.mint(vm.addr(deployerPk), deposit);
        HoldfastVault vault = HoldfastVault(
            factory.createVault(
                vm.envAddress("OWNER_ADDR"),
                vm.envOr("INSTANT_CAP", 1 * U),
                vm.envOr("RECALL_WINDOW", uint256(300)),
                vm.envOr("GUARDIAN_PK_HASH", bytes32(0)),
                vm.envAddress("RECOVERY_ADDR")
            )
        );
        registry.setVault(address(vault), true);
        token.approve(address(vault), deposit);
        vault.deposit(deposit);
        vm.stopBroadcast();

        _register(registry, token, pharmacyPk, "Kestrel Pharmacy", pharmacyBond);
        _register(registry, token, haulagePk, "Kestrel Haulage", haulageBond);

        vm.writeJson(string.concat('"', vm.toString(address(vault)), '"'), "./deployments.json", ".vault");
        console.log("vault", address(vault));
    }

    function _fund(MockTUSD8 token, bool mock, address to, uint256 amount, uint256 gasDrop) internal {
        if (mock) token.mint(to, amount);
        if (to.balance < gasDrop) payable(to).transfer(gasDrop - to.balance);
    }

    function _register(PayeeBondRegistry registry, MockTUSD8 token, uint256 pk, string memory name, uint256 bond)
        internal
    {
        if (registry.idOf(vm.addr(pk)) != 0) return;
        vm.startBroadcast(pk);
        token.approve(address(registry), bond);
        registry.register(name, bond);
        vm.stopBroadcast();
    }
}
