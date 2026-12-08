// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {PayeeBondRegistry} from "../src/PayeeBondRegistry.sol";
import {HoldfastFactory} from "../src/HoldfastFactory.sol";

/// env: DEPLOYER_PK (required); TUSD8 (unset or 0x0 = deploy MockTUSD8), ARBITER, ROTATION_DELAY, UNBOND_LOCK, CAP_WINDOW (optional).
/// Writes public addresses only to ./deployments.json; scripts/deployments.mjs turns it into app/src/deployments.json.
contract Deploy is Script {
    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_PK");
        address deployer = vm.addr(pk);
        address tusd8 = vm.envOr("TUSD8", address(0));
        address arbiter = vm.envOr("ARBITER", deployer);
        bool mock = tusd8 == address(0);

        vm.startBroadcast(pk);
        if (mock) tusd8 = address(new MockTUSD8());
        PayeeBondRegistry registry = new PayeeBondRegistry(
            IERC20(tusd8),
            arbiter,
            vm.envOr("ROTATION_DELAY", uint256(120)),
            vm.envOr("UNBOND_LOCK", uint256(300)),
            vm.envOr("CAP_WINDOW", uint256(30 days))
        );
        HoldfastFactory factory = new HoldfastFactory(IERC20(tusd8), registry);
        vm.stopBroadcast();

        string memory o = "d";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "tUSD8", tusd8);
        vm.serializeBool(o, "mockToken", mock);
        vm.serializeAddress(o, "registry", address(registry));
        vm.serializeAddress(o, "factory", address(factory));
        vm.serializeAddress(o, "arbiter", arbiter);
        vm.serializeUint(o, "startBlock", block.number);
        string memory json = vm.serializeAddress(o, "vault", address(0));
        vm.writeJson(json, vm.envOr("DEPLOYMENTS_FILE", string("./deployments.json")));
        console.log("tUSD8", tusd8);
        console.log("registry", address(registry));
        console.log("factory", address(factory));
    }
}
