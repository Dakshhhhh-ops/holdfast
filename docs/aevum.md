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
| ERC-4337 | EntryPoint v0.7 `0x0000000071727De22E5E9d8BAf0edAc6f37da032` has code. `https://bundler.qday.info` answers `eth_supportedEntryPoints` with that address and `eth_chainId` with `0xabe5`. The starter kit says there is "no officially supported bundler or paymaster", and we found no published paymaster address, so Holdfast uses its own EIP-712 relayer. | RPC-verified 9 Dec (`cast code`, `curl`) |
| Other live infra | "x402 payments, a stablecoin paymaster, ERC-4337 smart accounts, and agent wallets" are live on testnet. Mainnet (chain 44002) is planned for Q1 2027. | [qday.io/build](https://qday.io/build), [wiki](https://wiki.qday.info/Knowledge/reference/chains) |

### Post-quantum precompiles (ML-DSA / Falcon / SLH-DSA)
- **None documented.** Neither the official build page nor the chain-params wiki lists a PQ precompile ([qday.io/build](https://qday.io/build), [wiki](https://wiki.qday.info/Knowledge/reference/chains)).
- One entry says an "ML-DSA-65 verification precompile" is planned for Phase 2 and is not on the testnet yet ([antitout-aevum](https://github.com/LeDenti/antitout-aevum)). UNVERIFIED.
- Another entry deployed a pure-Solidity ML-DSA-65 verifier (eth-act/ml-dsa-fv) at `0x3066c6fff86d50FcEC743A6CD9f363e710919919`. It reports about 3.71M gas per verification ([signatory](https://github.com/a252937166/signatory)). UNVERIFIED.
- QDay publishes a PQC SDK: https://github.com/qday-io/qday-pqc-sdk (linked from signatory).
- Standard precompiles respond: sha256 at `0x02` returns the expected hash, and blake2f at `0x09` rejects bad input. RPC-verified.
- For Holdfast this means keccak-based Lamport in Solidity is a sound choice: it needs no precompile.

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
