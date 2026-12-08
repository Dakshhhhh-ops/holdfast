// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {MockTUSD8} from "../src/MockTUSD8.sol";
import {PayeeBondRegistry} from "../src/PayeeBondRegistry.sol";
import {HoldfastFactory} from "../src/HoldfastFactory.sol";
import {HoldfastVault} from "../src/HoldfastVault.sol";
import {MockIdentity8004} from "../src/MockIdentity8004.sol";

/// Reads ./deployments.json (from Deploy). Registers the three demo payees, creates and authorizes the demo
/// vault, deposits funds, registers each payee as an ERC-8004 agent (registry.identity()) and links it, and writes vault + payee addresses back to ./deployments.json.
/// env (root .env names): DEPLOYER_PK (registry owner, funds everything), OWNER_PK (vault signer),
///      PHARMACY_PK, HAULAGE_PK, NORTHGATE_PK, OWNER_RECOVERY_HASH (keccak256 of the owner's first recovery
///      secret; scripts compute it from OWNER_RECOVERY_SEED so the seed never reaches forge) required;
///      RECOVERY_ADDR, GUARDIAN_PK_HASH, INSTANT_CAP, RECALL_WINDOW, DEPOSIT, *_BOND, GAS_DROP optional.
/// The guardian is left unset on purpose: the app's "Set up guardian" step sets it on chain.
/// Real tUSD8 (mockToken=false): the deployer must hold bonds + deposit = 3.7 tUSD8 with the defaults
/// (the faucet gives 5), and the payees get their bond from the deployer.
contract Seed is Script {
    uint256 constant U = 1e6;

    function run() external {
        string memory file = vm.envOr("DEPLOYMENTS_FILE", string("./deployments.json")); // local runs use ./deployments.anvil.json
        string memory d = vm.readFile(file);
        MockTUSD8 token = MockTUSD8(vm.parseJsonAddress(d, ".tUSD8"));
        bool mock = vm.parseJsonBool(d, ".mockToken");
        PayeeBondRegistry registry = PayeeBondRegistry(vm.parseJsonAddress(d, ".registry"));
        HoldfastFactory factory = HoldfastFactory(vm.parseJsonAddress(d, ".factory"));

        uint256 deployerPk = vm.envUint("DEPLOYER_PK");
        address owner = vm.addr(vm.envUint("OWNER_PK"));
        uint256 deposit = vm.envOr("DEPOSIT", uint256(2_500_000)); // 2.5 tUSD8
        uint256 gasDrop = vm.envOr("GAS_DROP", uint256(0.01 ether));
        uint256[3] memory pks = [vm.envUint("PHARMACY_PK"), vm.envUint("HAULAGE_PK"), vm.envUint("NORTHGATE_PK")];
        uint256[3] memory bonds = [
            vm.envOr("PHARMACY_BOND", U / 2), // 0.5
            vm.envOr("HAULAGE_BOND", U / 2), // 0.5
            vm.envOr("NORTHGATE_BOND", U / 5) // 0.2: the bonded scammer, small on purpose
        ];
        string[3] memory names = ["Kestrel Pharmacy", "Kestrel Haulage", "Northgate Supply Co"];

        vm.startBroadcast(deployerPk);
        for (uint256 i; i < 3; ++i) {
            address p = vm.addr(pks[i]);
            if (registry.idOf(p) == 0) _fund(token, mock, p, bonds[i]);
            _gas(p, gasDrop);
        }
        _gas(owner, gasDrop); // owner pays gas for createVault, the scene 0 deposit and the scene 3 refusals
        if (mock) token.mint(vm.addr(deployerPk), deposit);
        vm.stopBroadcast();

        HoldfastVault vault = _createVault(factory, vm.addr(deployerPk));

        vm.startBroadcast(deployerPk);
        registry.setVault(address(vault), true);
        token.approve(address(vault), deposit);
        vault.deposit(deposit);
        vm.stopBroadcast();

        for (uint256 i; i < 3; ++i) {
            _register(registry, token, pks[i], names[i], bonds[i]);
            _link8004(registry, pks[i], names[i]);
        }

        _write(file, d, vault, pks);
        console.log("vault", address(vault));
    }

    function _write(string memory file, string memory d, HoldfastVault vault, uint256[3] memory pks) internal {
        string memory o = "s";
        vm.serializeUint(o, "chainId", block.chainid);
        vm.serializeAddress(o, "tUSD8", vm.parseJsonAddress(d, ".tUSD8"));
        vm.serializeBool(o, "mockToken", vm.parseJsonBool(d, ".mockToken"));
        vm.serializeAddress(o, "registry", vm.parseJsonAddress(d, ".registry"));
        vm.serializeAddress(o, "identity", address(PayeeBondRegistry(vm.parseJsonAddress(d, ".registry")).identity()));
        vm.serializeAddress(o, "factory", vm.parseJsonAddress(d, ".factory"));
        vm.serializeAddress(o, "arbiter", vm.parseJsonAddress(d, ".arbiter"));
        vm.serializeUint(o, "startBlock", vm.parseJsonUint(d, ".startBlock"));
        vm.serializeAddress(o, "owner", vault.owner());
        vm.serializeAddress(o, "recoveryAddress", vault.recoveryAddress());
        vm.serializeAddress(o, "pharmacy", vm.addr(pks[0]));
        vm.serializeAddress(o, "haulage", vm.addr(pks[1]));
        vm.serializeAddress(o, "northgate", vm.addr(pks[2]));
        vm.writeJson(vm.serializeAddress(o, "vault", address(vault)), file);
    }

    /// The factory only lets an owner create its own vault, so this is broadcast from OWNER_PK.
    function _createVault(HoldfastFactory factory, address deployer) internal returns (HoldfastVault vault) {
        uint256 ownerPk = vm.envUint("OWNER_PK");
        vm.startBroadcast(ownerPk);
        vault = HoldfastVault(
            factory.createVault(
                vm.addr(ownerPk),
                vm.envOr("INSTANT_CAP", 1 * U),
                vm.envOr("RECALL_WINDOW", uint256(300)),
                vm.envOr("GUARDIAN_PK_HASH", bytes32(0)),
                vm.envOr("RECOVERY_ADDR", deployer),
                vm.envBytes32("OWNER_RECOVERY_HASH")
            )
        );
        vm.stopBroadcast();
    }

    function _fund(MockTUSD8 token, bool mock, address to, uint256 amount) internal {
        if (mock) token.mint(to, amount);
        else require(token.transfer(to, amount), "transfer");
    }

    function _gas(address to, uint256 gasDrop) internal {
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

    /// The payee mints an ERC-8004 identity (agentWallet defaults to the payee) and links it. Skipped if linked.
    /// shortcut: agentId comes from the pre-broadcast simulation; if another register() lands in between on the
    /// shared registry, linkAgent reverts NotAgentWallet (safe) and Seed must be re-run.
    function _link8004(PayeeBondRegistry registry, uint256 pk, string memory name) internal {
        address identity = address(registry.identity());
        (bool linked,,) = registry.agentOf(vm.addr(pk));
        if (identity == address(0) || linked) return;
        string memory file = string.concat(
            '{"type":"https://eips.ethereum.org/EIPS/eip-8004#registration-v1","name":"',
            name,
            '","description":"Holdfast bonded payee. Bond and lookalike-proof name in PayeeBondRegistry ',
            vm.toString(address(registry)),
            '","supportedTrust":["crypto-economic"],"active":true}'
        );
        vm.startBroadcast(pk);
        uint256 agentId =
            MockIdentity8004(identity).register(string.concat("data:application/json;base64,", vm.toBase64(bytes(file))));
        registry.linkAgent(agentId);
        vm.stopBroadcast();
        console.log(name, "ERC-8004 agentId", agentId);
    }
}
