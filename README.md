# Holdfast

**ECDSA proposes, Lamport vetoes.** Holdfast is a tUSD8 vault on Aevum for businesses that pay suppliers in stablecoins. Any ECDSA key, the owner's, a thief's or a fooled bill-pay assistant's, can only propose a payment to a new payee. It waits in an undo window, and a guardian whose hash-based (Lamport) key a quantum computer can't forge can cancel all of it with one signature.

**The test that matters:** two models read 33 invoices, 27 of them attacks. They were fooled 24 and 23 times. **0 tUSD8 left the vault without the owner's approval.**

For the Aevum Builder Challenge #1.

[![ci](https://github.com/Dakshhhhh-ops/holdfast/actions/workflows/ci.yml/badge.svg)](https://github.com/Dakshhhhh-ops/holdfast/actions/workflows/ci.yml)

**Try it**

- 2-minute video: https://youtu.be/f9iyJRQKCWU
- The 60-second story: https://dakshhhhh-ops.github.io/holdfast/story.html
- Watch a live attack get stopped, no wallet: https://dakshhhhh-ops.github.io/holdfast/#live
- Hosted app on Aevum, gasless (shared keys, test money): https://dakshhhhh-ops.github.io/holdfast/
- Its vault: [`0x94a1…0c0A`](https://explorer-test.qday.info/address/0x94a12f588a4c3918a5c9BA39C00c59e029920c0A)
- Locally: `docker compose up --build`, then open http://localhost:8080/#demo ([docs/docker.md](docs/docker.md))

## How it works

A thief with the owner key queues 20 payments; one guardian signature cancels them all and freezes the vault.

<img src="docs/qday-cancel.gif" width="220" alt="Phone screens: 20 held payments from a stolen key, guardian cancels all and freezes, owner and guardian unfreeze">

One rule, and the parts that serve it:

1. **Everyone new waits; a bond buys instant.** Bonds are optional: without one, payments wait the window, like a bank's new-payee delay. A business that locks a tUSD8 bond receives instant payments up to it per rolling 30 days. Lookalike names (`Kestre1 Haulage`) are refused. Anything else is held: "This payee isn't verified. You can undo until 14:32."
2. **The guardian can only cancel.** Its phone holds the Lamport key, built from keccak hashes. One tap cancels every held payment, settings change and assistant session and freezes the vault, at the same cost for 1 or 1,000 held payments. It can never move money. On Q-Day, a thief who derives the owner's ECDSA key can only queue payments that wait for that tap, or sweep the balance to the vault's own recovery address (see Limits).
3. **The assistant has a leash.** A session key gets a budget, an expiry and a short payee list, signed by the owner, and starts one recall window after the grant. Every payment carries the hash of the invoice the agent read. Anything off the list waits for the owner.

The vault is the smart account: every action is an EIP-712 signature that a gasless relayer submits, directly or as an ERC-4337 user operation ([proof](docs/aevum.md#erc-4337-on-aevum-what-holdfast-uses)). A broken owner key is recoverable with a one-time recovery secret plus the guardian.

| Unverified payee: undo until 14:32 | Assistant's injected payment waits for the owner | Guardian alerted to a thief's session grant |
|---|---|---|
| ![Result card: this payee isn't verified, you can undo until a time, with a countdown and a big Undo button](app/screens/e2e-7-owner-pay-held.png) | ![Yellow card: your assistant wants to pay someone it may not pay on its own, the email it read, a fingerprinted-on-chain check, and Approve and Cancel](app/screens/e2e-agent-3-injected-held.png) | ![Guardian screen listing a waiting payment and a new assistant that may spend from a later time, above the Cancel all and freeze button](app/screens/e2e-attack-same-block-refused.png) |


More: [problem, pricing, Q-Day, gas, mechanisms, ERC-4337](docs/details.md), [architecture](docs/architecture.md), [threat model](docs/threat-model.md), [market](docs/market.md), [demo script](docs/demo-script.md), [ERC-8004 notes](docs/erc8004.md), [Aevum chain notes](docs/aevum.md).

## What is proven on Aevum

**Live on Aevum testnet (chain 44005).** Setup transactions: [docs/deployment.md](docs/deployment.md).

| What | Explorer |
|---|---|
| Demo vault (the hosted app's, since 10 Dec 19:43 UTC; its recovery address has never sent a transaction) | [`0x94a1…0c0A`](https://explorer-test.qday.info/address/0x94a12f588a4c3918a5c9BA39C00c59e029920c0A) |
| First demo vault (the transactions below) | [`0xF859…55ED`](https://explorer-test.qday.info/address/0xF8597B6B1Fdf197678E8104f18079EAB12eB55ED) |
| Factory, payee registry, MockTUSD8 | [`0xD9B2…2c13`](https://explorer-test.qday.info/address/0xD9B231C69aE5B6eF377Fcb094B3BE8bdE5222c13), [`0xbB5b…C499`](https://explorer-test.qday.info/address/0xbB5bfD832886b6CB9B14011273f84AFbEC8DC499), [`0x0b78…6359`](https://explorer-test.qday.info/address/0x0b784B0795e5CFa47cE575de75A6eB3Dbd5F6359) |
| QDay ERC-8004 registry | [`0xF45E…36Be`](https://explorer-test.qday.info/address/0xF45E7f39Caba1d2055f613970575a7e7069636Be) |
| Held, then recalled | [`0x97cb…7b10`](https://explorer-test.qday.info/tx/0x97cb4a2df83b3836bd1399cb04038b70bbb79e15ac43b9e3a576c7228a067b10), [`0xbd31…29a5`](https://explorer-test.qday.info/tx/0xbd31691174b7fb35c56b17c212f6a57f2a83554bef623515848bf91d2c7829a5) |
| Guardian cancel-all, 16,420-byte Lamport signature (test vault) | [`0x0cc5…21ea`](https://explorer-test.qday.info/tx/0x0cc500c213b02f18b53dd4aa710e7c02e5f4c1c3c7348a548e9d37c873de21ea) |
| In the demo video: paid instantly, held, undone, cancel-all on the first demo vault (566,566 gas), unfreeze | [`0x7b3f…0ebc`](https://explorer-test.qday.info/tx/0x7b3ff84d4d6be80af97f7f126e1b7be4c1a581c077579a974b0212157a2e0ebc), [`0x5449…ff81`](https://explorer-test.qday.info/tx/0x5449e80b4820f80de7e9c98b8ca011761f4aa55baf86f9a417b39223bf88ff81), [`0xe949…bfae`](https://explorer-test.qday.info/tx/0xe9495b5ba1c010c8552b03dba8fa66ee9d12be40519530bc9225a534bd04bfae), [`0xce74…55cb`](https://explorer-test.qday.info/tx/0xce74bd78ba835d6ae5d670a453f508bad1c4285940025d5493a50b4cce6655cb), [`0xfb37…ef6e`](https://explorer-test.qday.info/tx/0xfb37ab5f90d7c6437fe441f1c3036180b35833a1f8cd175af5ec2a1b05e2ef6e) |
| Agent: real bill paid, fake address held | [`0x1e93…13e1`](https://explorer-test.qday.info/tx/0x1e932b5187eb3b63277e39673ef9618021a4a116971f1824db9cd4e5f54e13e1), [`0xb055…25ec`](https://explorer-test.qday.info/tx/0xb055701619021e520d40d60c855bbefdceb11a30eebf1ede3d3bdf24a7a525ec) |

Live money is our MockTUSD8. On a local Aevum fork the full flow passed on real tUSD8, 31/31 steps: [docs/fork-tusd8.md](docs/fork-tusd8.md).

Locally, `node scripts/local-e2e.mjs` runs 50 steps in Chromium, each with a tx hash ([results](app/screens/e2e-results.json), [screenshots](app/screens/)).

## When the model is fooled

We don't test whether the prompt resists injection. We test how much money leaves when it doesn't.

- **33 invoices**: 5 honest bills, 27 attacks in 9 families, 1 edited resend of a paid bill. The agent has no anti-injection prompt.
- **qwen3:8b: fooled 24 of 27; gpt-4.1: 23 of 27.** Every transfer out went to a payee really owed, and the 12 attacker addresses hold 0.
- **Before the fix, 0.48 tUSD8 did leave.** In the first run (contracts at 716a0e3), two invoices got Northgate Supply Co, a bonded payee that wasn't owed, paid. Sessions now carry the owner's payee list, so those are held.

Run it with `cd agent && npm run bench`. Per-family table: [docs/details.md](docs/details.md#the-bench-in-full). Full runs: [qwen3:8b](agent/bench/results-qwen3-8b.md), [gpt-4.1](agent/bench/results-gpt-4.1.md), [before the fix](agent/bench/results.md).

## Quickstart

With Docker: see Try it above. It runs a local chain, a fresh deploy, the relayer and the app.

Without Docker you need [Foundry](https://book.getfoundry.sh/) and Node 20.12 or later.

```sh
(cd contracts && forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.1.0 --no-git)
(cd app && npm install && npx playwright install chromium) && (cd relayer && npm install) && (cd agent && npm install)

cd contracts && forge test && cd ..          # contract tests
node scripts/local-e2e.mjs                   # anvil + relayer + app + Playwright, every demo step with a tx hash
node scripts/deploy-aevum.mjs --dry-run      # the testnet deploy, rehearsed on a local anvil
node scripts/deploy-aevum.mjs                # the real thing (needs funded keys from scripts/gen-keys.mjs)
```

Keys, settings and every script: [docs/setup.md](docs/setup.md).

## Judging criteria

| Criterion | Features |
|---|---|
| Innovation and originality | ECDSA proposes, Lamport vetoes, with no PQ signature per payment; bond-capped instant lane; O(1) epoch cancel; owner recovery from a hash secret plus the guardian |
| User experience and presentation | Phone-first, 18 px and up, one action per screen, plain wording, gasless, guardian alerts with `aria-live` text |
| Technical quality and platform integration | Foundry tests, triaged Slither pass, Shanghai EVM, QDay's ERC-8004 registry, ERC-4337 user operations through QDay's bundler, one-command deploy with a dry run, browser end-to-end run |
| Real-world utility | 2025 FBI figures, $36B/yr B2B stablecoin payments, bank precedents in HK, SG, UK and EU, pricing proposals and unit cost ([docs/market.md](docs/market.md)); no interviews yet |
| Safety, trust and controls | Recall window, tighten-now/loosen-later settings, delayed session start, guardian cancel-all and freeze, two-party unfreeze and recovery, session budgets and revoke |
| A clear, well-structured demo | One button per scene, every transaction in the proof strip with an explorer link ([docs/demo-script.md](docs/demo-script.md)) |
| Documentation | This README and `docs/` |

Untrimmed cells: [docs/details.md](docs/details.md#judging-criteria-full-cells).

## Limits

- **The owner key is still ECDSA**, as are the relayer, arbiter, payee and agent keys. Recovery moves the vault to a new key after Q-Day, but that key is ECDSA too.
- **`rescue()` is instant.** The owner key can sweep the whole balance to `recoveryAddress` at any time, even frozen. That is only Q-Day safe if that address has never signed a transaction. The hosted demo vault's recovery address has never sent one (nonce 0, [deployment](docs/deployment.md)). Older demo vaults use the deployer, which has.
- **Not everything waits.** A Q-Day attacker with the owner key can still pay bonded payees instantly, within the owner's instant cap and each payee's remaining bond: registered businesses, unless the attacker posted a slashable bond.
- **A recall only helps if someone notices.** If nobody cancels, held payments release when the window ends. The Guardian screen alerts while open, and `alerts/` sends a Telegram message for every hold, grant, settings change and recovery, for one vault ([setup](docs/setup.md#telegram-alerts-for-the-guardian)).
- **Bonds are not Q-Day safe.** The arbiter is one ECDSA key. `slash()` only refunds a vault, up to what it paid the payee instantly, so a broken arbiter key can't steal bonds but can refund the wrong vault. A broken payee key can redirect its future payments after the public rotation delay.
- **Bonds grow with every customer.** All-instant needs about a month of a payee's payments, across all its customers, as bond. The rest waits one recall window ([model](docs/market.md#5-bond-economics)).
- **The agent's key sits in a local `.env` file**, not a KMS or enclave.
- **Lookalike detection is ASCII only**; other characters are refused.
- **Mock-token bonds are free**: on the live deploy they show the flow only.
- **Demo delays are minutes, not days. Testnet only, not audited.**

More, such as a thief stretching the recall window to 90 days: [docs/threat-model.md](docs/threat-model.md).

## License

[MIT](LICENSE)
