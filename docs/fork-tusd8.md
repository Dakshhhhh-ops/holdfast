# Holdfast on real tUSD8 (local fork)

31 of 31 steps passed. Run on 2026-12-10 20:49 UTC.

This is a local anvil fork of Aevum testnet, not the live chain. Nothing here was sent to chain 44005. The fork copies live state at block 5363868, so the token below is the real tUSD8 contract code and storage, run on our machine.

## Setup

| Item | Value |
|---|---|
| Forked from | https://rpc-test.qday.info (chain 44005) at block 5363868 |
| Fork flags | `anvil --fork-url https://rpc-test.qday.info --chain-id 44005 --hardfork shanghai --gas-price 1000000000 --base-fee 0` |
| Token | real tUSD8 `0x456569838f1d43009A91ebA4263147Afd7233483` (Circle FiatToken v2.x behind a proxy, 6 decimals) |
| PayeeBondRegistry (fork) | `0xed977e14c523a0063cc85fc8118960576e977174` |
| HoldfastFactory (fork) | `0xec6000cd5b329993236079acd79b9f446a411079` |
| HoldfastVault (fork) | `0x7bd92fE4251995b1B92718E5c03E7F772aa0246c` |
| Accounts | fresh throwaway keys, made each run, given 10 fork tQDAY with `anvil_setBalance` |

## How tUSD8 was minted on the fork

tUSD8 only lets configured minters mint. On the fork we called `anvil_impersonateAccount` on the token's `masterMinter()` (`0x4d4b7031D35B74215bebe33F6AF6e682Ea99d0b1`, a contract). As that address it ran `configureMinter(ourMinter, 100 tUSD8)`. Our minter then called the real `mint()`. Balances in the table are read with `balanceOf` on the real token address. This only works on a fork. On the live chain we still have no minter role.

The blacklist and pause edges work the same way: we impersonated `blacklister()` and `pauser()` (both `0x94ef5dB164e7BBf4149e298c5588C035Ea8E9C05`).

## Steps

Vault settings: instant cap 1 tUSD8, recall window 300 s, guardian = Lamport key #0. "eth_call, reverted" means the call was simulated and reverted, so no tx was mined.

| # | Step | Tx (fork) | Gas | Result | Balances after (tUSD8) |
|---|---|---|---|---|---|
| 1 | masterMinter.configureMinter(minter, 100 tUSD8) [impersonated] | `0x0e4dde56…e2c31a` | 79335 | pass | masterMinter 0x4d4b7031D35B74215bebe33F6AF6e682Ea99d0b1 |
| 2 | tUSD8.mint(owner, 10) | `0xd4fe8317…791a61` | 73060 | pass | owner 10 |
| 3 | tUSD8.mint(payee, 1) | `0x5343eb31…bee408` | 73072 | pass | payee 1 |
| 4 | deploy PayeeBondRegistry(token = real tUSD8) | `0xa5b5f7c8…49b3f0` | 2128143 | pass | 0xed977e14c523a0063cc85fc8118960576e977174 |
| 5 | deploy HoldfastFactory(token = real tUSD8) | `0x0f9da7d9…c5c9b4` | 3907722 | pass | 0xec6000cd5b329993236079acd79b9f446a411079 |
| 6 | owner: factory.createVault(cap 1, window 300 s, guardian key #0) | `0x198e6007…0cbfa4` | 3415841 | pass | 0x7bd92fE4251995b1B92718E5c03E7F772aa0246c |
| 7 | registry.setVault(vault, true) | `0x6078595e…49c32a` | 47827 | pass |  |
| 8 | (a) owner approve(vault, 3) | `0xca2bd454…ada3db` | 55580 | pass |  |
| 9 | (a) owner vault.deposit(3 tUSD8) | `0x693d80e8…9fb3b1` | 70372 | pass | vault 3, owner 7 |
| 10 | (b) pay 0.5 to unverified address -> held | `0xc9fe48c1…83a64f` | 272972 | pass | payee 0, vault 3, held 0.5 |
| 11 | (b) owner recall(id) = undo | `0xe98bc484…b59493` | 65133 | pass | payee 0, vault 3, held 0 |
| 12 | (c) payee approve(registry, 0.5) | `0x96c4a151…38709b` | 55580 | pass |  |
| 13 | (c) payee register("Kestrel Pharmacy", bond 0.5 tUSD8) | `0x067c07aa…3d736d` | 203610 | pass | registry holds bond 0.5, payee 0.5 |
| 14 | (c) pay 0.2 to bonded payee -> instant | `0xea6b59a5…a8e9df` | 267532 | pass | payee 0.7, vault 2.8, held 0 |
| 15 | (d) pay 0.3 to unverified address -> held | `0xdc2b0a38…4ab10b` | 272972 | pass | vault 2.8, held 0.3 |
| 16 | (d) pay 0.4 to unverified address -> held | `0x1100672b…7bb336` | 238772 | pass | vault 2.8, held 0.7 |
| 17 | (d) pay 0.5 to unverified address -> held | `0x44a2ff6f…e54ebe` | 238772 | pass | vault 2.8, held 1.2 |
| 18 | (d) guardianCancelAll (Lamport key #0 -> #1) | `0xc2881cb0…597e6e` | 600316 | pass | frozen true, payee 0, vault 2.8, held 0 |
| 19 | (d) release(cancelled id) after 301 s | (eth_call, reverted) |  | pass | reverted: Frozen; vault 2.8, held 0 |
| 20 | (e) unfreeze (owner + Lamport key #1 -> #2) | `0x1908e61e…07607f` | 564362 | pass | frozen false, vault 2.8, held 0 |
| 21 | (edge) pay 0.6 to second unverified address -> held | `0x539ffafb…853f43` | 292860 | pass | vault 2.8, held 0.6 |
| 22 | (edge) tUSD8.blacklist(that payee) [blacklister impersonated] | `0xa29e2d99…b26de2` | 54655 | pass | blacklister 0x94ef5dB164e7BBf4149e298c5588C035Ea8E9C05 |
| 23 | (edge) release(held id) to blacklisted payee | (eth_call, reverted) |  | pass | reverted: Blacklistable: account is blacklisted; payee 0, vault 2.8, held 0.6 |
| 24 | (edge) owner recall(held id) after blacklist | `0x011cedce…aab1fc` | 65133 | pass | vault 2.8, held 0 |
| 25 | (edge) pay 0.25 to unverified address -> held | `0x36c39f13…bfdf80` | 292872 | pass | vault 2.8, held 0.25 |
| 26 | (edge) tUSD8.pause() [pauser impersonated] | `0x379ba89a…2cec52` | 34491 | pass | paused true |
| 27 | (edge) release(held id) while token paused | (eth_call, reverted) |  | pass | reverted: Pausable: paused; payee 0, vault 2.8, held 0.25 |
| 28 | (edge) rescue while token paused | (eth_call, reverted) |  | pass | reverted: Pausable: paused; recovery 0, vault 2.8, held 0.25 |
| 29 | (edge) tUSD8.unpause() | `0x575ccbfe…992202` | 34434 | pass | paused false |
| 30 | (edge) release(held id) after unpause | `0xd22b8718…b005e2` | 92478 | pass | payee 0.25, vault 2.55, held 0 |
| 31 | (f) owner rescue() -> recovery address | `0x73ad2472…9a49ba` | 101167 | pass | recovery 2.55, vault 0 |

## FiatToken edges

1. Blacklist. A payment of 0.6 tUSD8 was held for an address. The blacklister then blacklisted that address. After the 300 s window, `release()` reverts inside the token's `transfer`. The 0.6 stays in the vault. The owner can still `recall()` it, which frees it for other use.
2. Pause. While the token is paused, `release()` and `rescue()` both revert. No money moves, so held funds stay in the vault. After `unpause()`, the same held payment releases normally.
3. Limits. If the vault address itself were blacklisted, no transfer out of it could happen, including `rescue()`. Holdfast cannot work around a token issuer's freeze. Not run here.

## Reproduce

```
node scripts/fork-tusd8.mjs
```

Needs Foundry (`anvil`, `forge`), `contracts/lib` installed and `app/node_modules`. The Aevum RPC is sometimes slow; the fork retries 10 times. Takes about 1 to 3 minutes. It rewrites this file.
