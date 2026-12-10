# Aevum testnet and challenge facts

Checked 8 Dec 2026. "RPC-verified" means I queried https://rpc-test.qday.info myself on that date. UNVERIFIED means I found it only in another team's repo, not in an official source or on chain.

## Network (QDay Aevum testnet)

| Fact | Value | Source |
|---|---|---|
| Chain ID | `44005` (`0xabe5`) | RPC-verified (`eth_chainId` returned `0xabe5`); [qday.io/build](https://qday.io/build); [wiki chains page](https://wiki.qday.info/Knowledge/reference/chains) |
| RPC | `https://rpc-test.qday.info` | RPC-verified; [qday.io/build](https://qday.io/build) |
| WebSocket | `wss://rpc-test.qday.info` | [qday.io/build](https://qday.io/build), [wiki](https://wiki.qday.info/Knowledge/reference/chains) (not tested) |
| Explorer | `https://explorer-test.qday.info` (tx links: `/tx/<hash>`) | [qday.io/build](https://qday.io/build), [wiki](https://wiki.qday.info/Knowledge/reference/chains). The `/tx/` path is UNVERIFIED. One entry says the explorer cannot verify contract source right now ([signatory](https://github.com/a252937166/signatory)). |
| Native gas token | tQDAY, 18 decimals | [qday.io/build](https://qday.io/build), [wiki](https://wiki.qday.info/Knowledge/reference/chains) |
| Faucet (gas) | https://faucet.qday.info/en: "5 tQDAY ... once every 24 hours per address" | [qday.io/builder-challenge](https://qday.io/builder-challenge), [qday.io/build](https://qday.io/build) |
| Faucet (tUSD8) | Verified Discord members can run `/faucet` once in #faucet to get 1 tQDAY + 5 tUSD8. The web faucet gives 1 tUSD8 per address per day, and only to an address that holds ETH, USDT or USDC on Ethereum mainnet (seen on the faucet page, 9 Dec 2026). | [qday.io/builder-challenge](https://qday.io/builder-challenge); [antitout-aevum](https://github.com/LeDenti/antitout-aevum) |
| Node / stack | `cdk-erigon/2.0-qday-v2.61.19-validium` (a Polygon CDK validium) | RPC-verified (`web3_clientVersion`) |
| EVM-equivalent? | Officially "EVM-compatible": Foundry, Hardhat, Remix, viem, ethers and wagmi work unmodified | [qday.io/build](https://qday.io/build) |
| EVM version | **Shanghai.** `PUSH0` works, but `TSTORE` and `MCOPY` return `invalid opcode`, so there is no Cancun. **Set `evm_version = "shanghai"` in foundry.toml**: solc 0.8.25+ targets Cancun by default. Also avoid OpenZeppelin `ReentrancyGuardTransient` and anything else that uses transient storage. | RPC-verified (`eth_call` with raw init code); matches [antitout-aevum](https://github.com/LeDenti/antitout-aevum) and [signatory](https://github.com/a252937166/signatory) |
| Block gas limit | `0x1c9c380` = 30,000,000 | RPC-verified (`eth_getBlockByNumber latest`) |
| Per-tx gas limit | No official figure. cdk-erigon also has zk-counter limits (keccak, steps), so a very heavy tx can fail even under 30M. UNVERIFIED. | none found |
| Gas price | `eth_gasPrice` = 1 gwei; baseFee = 7 wei | RPC-verified |
| `eth_getLogs` range | 1,000 blocks max on the public RPC; about 1 block/s | UNVERIFIED ([antitout-aevum](https://github.com/LeDenti/antitout-aevum)) |
| ERC-4337 | EntryPoint v0.7 `0x0000000071727De22E5E9d8BAf0edAc6f37da032` has code. `https://bundler.qday.info` answers `eth_supportedEntryPoints` with that address and `eth_chainId` with `0xabe5`. The bundler is QDay's fork of Alchemy's rundler and lands user operations. No published paymaster, account factory or x402 facilitator. Holdfast's relayer can submit through it: see [ERC-4337 on Aevum](#erc-4337-on-aevum-what-holdfast-uses). | RPC-verified 9 and 10 Dec (`cast code`, `curl`) |
| Other live infra | "x402 payments, a stablecoin paymaster, ERC-4337 smart accounts, and agent wallets" are live on testnet. Mainnet (chain 44002) is planned for Q1 2027. | [qday.io/build](https://qday.io/build), [wiki](https://wiki.qday.info/Knowledge/reference/chains) |

### Post-quantum precompiles (ML-DSA / Falcon / SLH-DSA)
- **None documented.** Neither the official build page nor the chain-params wiki lists a PQ precompile ([qday.io/build](https://qday.io/build), [wiki](https://wiki.qday.info/Knowledge/reference/chains)).
- One entry says an "ML-DSA-65 verification precompile" is planned for Phase 2 and is not on the testnet yet ([antitout-aevum](https://github.com/LeDenti/antitout-aevum)). UNVERIFIED.
- Another entry deployed a pure-Solidity ML-DSA-65 verifier (eth-act/ml-dsa-fv) at `0x3066c6fff86d50FcEC743A6CD9f363e710919919`. It reports about 3.71M gas per verification ([signatory](https://github.com/a252937166/signatory)). UNVERIFIED.
- QDay publishes a PQC SDK: https://github.com/qday-io/qday-pqc-sdk (linked from signatory).
- Standard precompiles respond: sha256 at `0x02` returns the expected hash, and blake2f at `0x09` rejects bad input. RPC-verified.
- For Holdfast this means keccak-based Lamport in Solidity is a sound choice: it needs no precompile.

## ERC-4337 on Aevum: what Holdfast uses

Checked 10 Dec 2026, on chain and against QDay's GitHub.

| Piece | What we found | Evidence |
|---|---|---|
| EntryPoint | v0.7 at `0x0000000071727De22E5E9d8BAf0edAc6f37da032`. v0.6 (`0x5FF1...2789`) and v0.8 (`0x4337...F108`) have no code. 13,797 txs to it so far. | `eth_getCode`; [explorer](https://explorer-test.qday.info/address/0x0000000071727De22E5E9d8BAf0edAc6f37da032) |
| Bundler | `https://bundler.qday.info`. QDay's fork of rundler ([qday-io/qday-bundler](https://github.com/qday-io/qday-bundler), chain spec `qday_testnet.toml`). Answers `eth_supportedEntryPoints`, `eth_estimateUserOperationGas`, `eth_sendUserOperation`, `eth_getUserOperationReceipt`, `rundler_maxPriorityFeePerGas` (about 20,000 wei). No `pm_*` or `pimlico_*` methods. Its signer is `0x5646...246A`. | `curl` |
| Paymaster | None published. The official build page says a stablecoin paymaster is live but gives no address ([qday.io/build](https://qday.io/build)). QDay's [demo-paymaster](https://github.com/qday-io/demo-paymaster) app runs on Polygon Amoy; its paymaster `0x8B91...E156` has no code on Aevum. In the last 768 user operations, 512 used one of 10 paymasters. Four are verified and were deployed by other teams. The busiest, `0x8DdF...3eFa` (233 ops), is unverified, deployed through the CREATE2 proxy by `0x94ef...9C05`, and embeds the tUSD8 address. No docs say who runs it or how to call it. Our keys hold 0 real tUSD8, so we could not use a tUSD8 paymaster anyway. | explorer logs API, `eth_getCode` |
| Account factory | None at the usual addresses (SimpleAccountFactory v0.6/v0.7, Safe 4337 module, Light, Kernel, Coinbase, Solady). Teams deploy their own. | `eth_getCode` |
| x402 facilitator | The build page says one is live. No URL, scheme or token is published, and we found none on GitHub. Not used. | [qday.io/build](https://qday.io/build) |
| Starter kit | "there's no officially supported bundler or paymaster ... You can deploy your own ERC-4337 setup if you want to, but the team won't support or debug it." | [aevum-starter-kit README](https://github.com/qday-io/aevum-starter-kit) |

### What Holdfast does with it

- `relayer/aa.js` adds an opt-in submit mode. With `SUBMIT_MODE=4337`, every vault call the relayer accepts goes as a v0.7 user operation through QDay's bundler and EntryPoint. The vault calldata does not change.
- The sender is a `RelayAccount` (`contracts/aa/RelayAccount.sol`, 60 lines, outside the vault contracts). It accepts a user operation only if the relayer key signed its hash. It can only call out when the EntryPoint or the relayer key asks.
- Gas comes from the account's own tQDAY. There is no paymaster to call, so none is used.
- The relayer checks the vault call with `eth_call` from the account first. A call that would revert is refused with the vault's error name, at no cost. After landing, the status comes from `UserOperationEvent.success`, not from the bundle tx.
- Live account: [`0x8B6C...e70A`](https://explorer-test.qday.info/address/0x8B6C5036A036642F745426eb30d6c6792648e70A), owner = relayer `0x6FCe...B19E`.

Live runs on 10 Dec (demo vault `0x94a1...0c0A`, 0.01 to the test stranger, then undo):

| Action | User operation hash | Bundle tx |
|---|---|---|
| Pay 0.01, held | `0x81699e5db56771c1cdeb5414c7eb81db53465acfcedf5b9e32c2a3819da2ac44` | [`0xdf6ea809...84f5`](https://explorer-test.qday.info/tx/0xdf6ea80960749c75e092480b30b3e32e05c2e574e8e8ac9c2b036b6cd77884f5) |
| Recall it | `0x3e30d8615d0359ff6a4bda5df08a551b96db25ecdd95967b8e75e40c4847e34b` | [`0xcdcfec9f...8b33`](https://explorer-test.qday.info/tx/0xcdcfec9f85c4e333c5a28b79a915fc0ce464f9d8ef691574b4b13f465ac58b33) |
| Pay 0.01, held | `0x7937dc57617ba6bc0f34657c03be23e4daf1e3a4ad966fc33ef848238ee3f139` | [`0x5adce24f...0d2d`](https://explorer-test.qday.info/tx/0x5adce24f1952d3ab45b86b3260c4aaa62d43e2e885aa3234525a159b16800d2d) |
| Recall it | `0x5f57dbd6b706b36c44f7350570927241a4344d57c534d277f73a1851a82a1853` | [`0xb5f44054...5a70`](https://explorer-test.qday.info/tx/0xb5f44054ffbfc977ff985c9a8eef5e9e560677dd48d670da43506b9d64995a70) |

One pay costs about 340,000 gas, or 0.0000000082 tQDAY at the bundler's price. A plain relayer tx is cheaper in gas. The point is to use Aevum's 4337 stack, not to save gas.

Limits:
- No paymaster, so no gas in tUSD8. If QDay publishes its paymaster, it plugs into the same user operation (`paymaster` fields); we have not tested that.
- One user operation at a time, nonce key 0, same as the plain path.
- A user operation looked up later by hash shows "reverted" without the vault's error name. A fresh send still returns the name.
- The hosted relayer runs the plain path until `SUBMIT_MODE=4337` and `AA_ACCOUNT` are set on it.

## tUSD8

| Fact | Value | Source |
|---|---|---|
| Address | `0x456569838f1d43009A91ebA4263147Afd7233483` | [qday.io/builder-challenge](https://qday.io/builder-challenge); has code on chain (RPC-verified) |
| Decimals | **6** | RPC-verified (`decimals()` = 6); "6 decimals on Aevum Testnet" ([qday.io/builder-challenge](https://qday.io/builder-challenge)) |
| name / symbol | `tUSD8` / `tUSD8`; `currency()` = `USD`; `version()` = `2` | RPC-verified |
| Implementation | Circle FiatToken v2.x behind a FiatTokenProxy. Implementation: `0xd6be708f41b07b2f4a7b48889b8e16626e317597` | RPC-verified (`implementation()`, ZeppelinOS proxy slot); described as "Circle's FiatToken v2.2" in [signatory](https://github.com/a252937166/signatory) |
| EIP-2612 permit | **Yes.** The implementation bytecode has selectors for `permit` (`d505accf`), `nonces` and `DOMAIN_SEPARATOR`. `DOMAIN_SEPARATOR()` = `0x7838e6c4...658022`. EIP-712 domain: name `tUSD8`, version `2` (inferred from FiatToken). | RPC-verified |
| EIP-3009 | **Yes.** `transferWithAuthorization`, `receiveWithAuthorization`, `cancelAuthorization` and `authorizationState` are present, including the v2.2 `bytes signature` overloads. `TRANSFER_WITH_AUTHORIZATION_TYPEHASH` = `0x7c7c6cdb...1c2267`. | RPC-verified |
| Other | Includes FiatToken `blacklist`/`isBlacklisted` and `pause`. Minting is limited to configured minters, so we cannot mint it ourselves; use the faucet. Total supply is about 3.23M tUSD8. | RPC-verified (selectors, `totalSupply`) |
| How to get it | Discord `/faucet` (5 tUSD8, once; needs Discord verification). The web faucet needs mainnet ETH/USDT/USDC holdings. Ask the organizers or other builders for more. Without it, deploy with `--mock-token` (our MockTUSD8, as the current deployment does). | [qday.io/builder-challenge](https://qday.io/builder-challenge) |

Holdfast impact: MockTUSD8 should use **6 decimals**. Vault deposits could use `permit` or EIP-3009 `receiveWithAuthorization` to make them gasless.

## Hackathon: Aevum Builder Challenge #1

Source for this whole section: https://qday.io/builder-challenge (official page). The DoraHacks page https://dorahacks.io/hackathon/qday returns 405 to automated fetches, so I read the [CompeteHub mirror](https://www.competehub.dev/en/competitions/dorahacksqday) instead.

- **Theme:** stablecoin payments. Build "one working payment flow with the test stablecoin tUSD8."
- **Tracks (quoted from the official page):** "Invoice Payments", "Payroll and Vesting", "Crowdfunding", **"Confirmation of Payee"**, **"Decentralized Payments"**, "Digital Ownership", "Native AI Assistants", "Or another business payment tool". Both tracks you asked about exist. The page does not describe them further. CompeteHub lists no tracks, only focus areas.
- **Prizes:** "$1,500 in USDT prizes" split "$800 for 1st, $500 for 2nd and $200 for 3rd." The overall ranking is not per track. Participants also get a fast track into the QDay mainnet builder program.
- **Judging (100 points):**
  - Innovation and originality: 20
  - User experience and presentation: 15
  - Technical quality and platform integration: 15
  - Real-world utility: 15
  - Safety, trust and controls: 15
  - A clear, well-structured demo: 10
  - Documentation: 10

  The official page says the "full criteria are in the kit": [starter kit (Google Drive)](https://drive.google.com/file/d/1QvkDX_lgbnKh4wZHc-gWMpWsn8YdHCOu/view?usp=sharing). I did not open it.
- **Submission requirements:**
  - "A public GitHub repository with clean, readable code."
  - Aevum integration: evidence the app uses QDay infrastructure, for example "smart contracts on Aevum Testnet or QDay dapps".
  - Live deployment: "A working demo, a prototype interface, or a packaged Docker image that runs the app."
  - Documentation covering the problem, system architecture, core workflows and technologies used.
  - Video: CompeteHub says "a video pitch" is required; the official page does not state a length. UNVERIFIED.
  - Top 5 finalists: "3 to 5-minute live demo on a video call". At least one team member must attend Demo Day.
  - No separate demo-URL or contract-address field is stated. Put the explorer links and addresses in the README anyway.
- **Deadline:** "Submissions close Dec 11, 08:00 UTC" (16:00 HKT). The build period runs Nov 16 to Dec 11.
- **Eligibility (quoted):**
  - "Solo, or a team of 2 to 4 formed before the event."
  - "All core building must happen during the build period, Nov 16 to Dec 11."
  - "All settlement and transaction traffic must happen on QDay Aevum Testnet."
  - "Prizes are subject to eligibility checks, and deadlines are firm."
  - CompeteHub: open to developers worldwide.
- **What the organizers emphasize:**
  - Safety/trust/controls carries 15 points.
  - Use of live QDay infrastructure (contracts on Aevum, paymaster/x402/4337).
  - One working tUSD8 flow.
  - CompeteHub also mentions ERC-8004 as an example of QDay infrastructure. UNVERIFIED on the official page.
  - I found no specific sponsor or judge quotes beyond this.
