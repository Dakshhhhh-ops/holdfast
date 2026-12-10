# Market: who it is for, who pays, and how it gets there

Every figure below has a source and a date in the [sources table](#sources). Numbers we made up to show a model are marked **illustration**. Prices are **our proposal**, not tested with customers. We have not interviewed anyone yet; the kit for that is [submission/validation-kit.md](../submission/validation-kit.md).

## Summary

- The problem is large and growing. US victims reported $20.877B in losses in 2025, up 26%. $11.366B of it was crypto-related, people aged 60 and over lost $7.748B (up 59%), and business email compromise lost $3.05B, the second-largest loss type (FBI IC3, Apr 2026). On-chain scam revenue was at least $14B in 2025, with impersonation scams up more than 1,400% (Chainalysis, 13 Jan 2026).
- Regulators already made banks add these controls: a lock (Hong Kong Money Safe, Singapore Money Lock), a delay (UK, up to 4 business days), a payee-name check (EU Verification of Payee) and a liability rule that makes banks pay for push-payment scams (UK PSR, £173m returned in year one). Stablecoins have none of these by default, and Hong Kong licensed its first stablecoin issuers on 10 Apr 2026.
- First audience: small businesses that pay suppliers in stablecoins, with a bill-pay assistant. Second: families of older savers.
- Paying customers could be the business (a monthly fee), payees (a bond plus an instant-lane fee), or a wallet or issuer that licenses it as a feature. All prices are proposals.
- A typical month for one vault is about 4.0M gas, which is about 0.0040 tQDAY at Aevum's 1 gwei.
- Bonds as built today are too big for large payees. We model it below, keep the contract unchanged for this submission, and put the fix (owner-trusted payees with a cooling-off window) first on the roadmap.

## 1. The problem, in 2025 numbers

| Figure | Value | Source, date |
|---|---|---|
| US internet crime losses reported, 2025 | $20.877B, 1,008,597 complaints, +26% on 2024 | FBI IC3 2025 report, Apr 2026 |
| Of which crypto-related | $11.366B, 181,565 complaints | same, p.52 |
| Losses by people aged 60+ | $7.748B, up 59% on 2024 | same |
| Crypto investment fraud | $7.228B, the largest single source of losses | same |
| Business email compromise | $3.05B, second-largest loss type after investment fraud ($8.65B) | same, p.7 |
| On-chain scam revenue, 2025 | at least $14B, projected above $17B; impersonation scams up more than 1,400% | Chainalysis, 13 Jan 2026 |
| Hong Kong deception cases, 2025 | 43,212 cases, about HK$8.1B lost (losses down 11.3%) | HK Government press release, 11 Feb 2026 |

Two of these map directly onto what Holdfast stops: a payment to a new or changed account (business email compromise, "we changed banks" invoices) and a payment pushed by someone pretending to be a bank, a boss or a relative (impersonation). Investment fraud is harder: the victim wants to pay. A hold only helps there if a guardian notices and says no.

## 2. Banks already do this

| Control | Where it is required or offered | Since | Fiat example | Holdfast equivalent | Source |
|---|---|---|---|---|---|
| Lock | Hong Kong: every retail bank offers Money Safe. Singapore: DBS, OCBC and UOB offer Money Lock | HK: all retail banks by 31 Dec 2025. SG: from Nov 2023 | Locked savings can't be paid out; HK unlocking needs a face-to-face check; SG had 78,000+ accounts and S$6.6B locked by Mar 2024 | The vault, plus the guardian's freeze, which only the owner and guardian together can lift | HKMA 30 Dec 2025; MAS 2 Apr 2024 |
| Delay | UK: banks may delay an outbound payment up to 4 business days when they reasonably suspect fraud | 30 Oct 2024 | A suspicious transfer is held while the bank checks | Payments to unverified payees wait a recall window; the owner or guardian can undo them | FCA FG24/6, 22 Nov 2024 |
| Payee check | EU: euro-area payment firms must check the payee's name against the account before a transfer | 9 Oct 2025 | "The name doesn't match this IBAN" warning | Bonded payee registry; lookalike names are refused; address changes wait and need the old key | Reg (EU) 2024/886, Art. 5c |
| Liability | UK: the sending and receiving firms split the cost of reimbursing push-payment scam victims 50/50, up to £85,000 per claim | 7 Oct 2024 | £173m returned in the first 12 months (88% of in-scope losses); £316m to 31 Mar 2026 | Explains who buys prevention: the firm that would otherwise pay the refund | PSR, Feb 2026 and Jul 2026 |

What Holdfast adds that a bank can't: it works without a bank, every rule is checked on chain where anyone can verify it, and the guardian's cancel uses a hash-based key that a quantum computer can't forge.

What it doesn't add: Money Safe asks for an in-person check before unlocking; Holdfast's equivalent is a second person (the guardian), not a branch visit.

## 3. Who we build for first

We compared the two audiences on five questions. Scores are our judgment from the sources above, not interview results.

| Question | Small businesses paying suppliers | Families of older savers |
|---|---|---|
| How often do they pay a new or changed account? | Often: new suppliers, and "we changed banks" emails are the business email compromise pattern ($3.05B, #2 loss type) | Rarely; most payments go to the same few payees |
| Would their payees post a bond? | Plausible: a supplier that wants to be paid at once has a reason, like a merchant paying a card fee | Less likely: a pharmacy or utility has thousands of customers and no reason to bond for one channel |
| Do they hold stablecoins today? | Some do. B2B stablecoin payments ran at $36B a year in Feb 2025, up 315% in a year, in a sample of 20 payment companies (Artemis, with Dragonfly and Castle Island). That is volume, not a count of small businesses: **we have no source for how many**; question 4 of interview guide A and survey question 4 test it | Rarely, as far as we know. Also untested |
| Fit with this hackathon's agentic-payments theme | Strong: the bill-pay assistant, scoped sessions and the injection bench (qwen3:8b fooled on 24 of 27 attacks, gpt-4.1 on 23 of 27; 0 tUSD8 left without approval on both) are built for this case | Weak: the assistant is a nice extra, not the core |
| Who pays? | The business, from its own budget, or the payments or accounts-payable tool it already uses | The adult child or the saver; comparable: EverSafe charges $7.49 to $26.99 a month |

**Choice: small businesses first.** Business email compromise is the clearest match to what the vault blocks, a supplier bond looks like a normal merchant fee, and the assistant bench is the strongest evidence we have.

**Families second.** The 60+ losses are larger ($7.748B against $3.05B), and the guardian design came from that case. But most of those losses are investment fraud, where the saver wants to pay, and families rarely hold stablecoins today. The product works the same for both; only the pitch and the first channel differ.

## 4. Willingness to pay and unit cost

### Who pays, three ways (all prices are our proposal)

| Model | Who pays | Proposed price | Anchor |
|---|---|---|---|
| Subscription | The business (or the family) | $9 a month per vault for a family, $29 a month for a business with an assistant | EverSafe, family alerts on bank accounts: $7.49, $16.99 and $26.99 a month (checked 9 Dec 2026) |
| Payee side | Payees that want instant settlement | The bond itself (refundable after unbonding) plus 0.1% of instant inflow | Card acceptance is the usual reference point; **we found no primary source to quote a rate**, so we don't |
| Licensing | A wallet, exchange or stablecoin issuer that offers it as a feature | Per active vault per month, negotiated | In Hong Kong and Singapore the banks give Money Safe and Money Lock away free, so in those markets the buyer is the institution, not the saver |

In the UK the sending and receiving firms split scam refunds 50/50 (PSR). Wherever a stablecoin firm ends up carrying a similar cost, prevention has a buyer. That rule does not cover stablecoins today; whether it ever will **needs legal review**.

### Cost to run one vault

Measured gas (execution gas from `forge test --match-contract GasTest -vv` on 9 Dec 2026, plus 21,000 base and calldata):

| Transaction | Execution gas | Calldata | Total gas |
|---|---|---|---|
| Instant payment to a bonded payee | 286,841 | 292 bytes, 2,380 gas | 310,221 |
| Held payment | 279,487 | 292 bytes, 2,380 gas | 302,867 |
| Release of a held payment (upper bound from `forge test --gas-report`, max 103,650) | 103,650 | small | about 125,000 |
| Guardian cancel-all (any number held) | 668,774 (forge test call, reads high) | 16,420 bytes, 261,916 gas | 566,566 to 600,550 measured on Aevum (1 and 20 held) |

Aevum gas price: `eth_gasPrice` on chain 44005 returned 1 gwei (1,000,000,000 wei) on 9 Dec 2026 (block 5,229,785).

Formula: monthly cost = (sum of gas for the month's transactions) x gas price x price of the native token.

Typical month (**illustration**: 10 instant payments, 2 held and released, no cancel):
10 x 310,221 + 2 x 302,867 + 2 x 125,000 = **3,957,944 gas = 0.0040 tQDAY at 1 gwei**.
With one guardian cancel that month: 4,909,634 gas = 0.0049 tQDAY.

tQDAY is a testnet token with no price. On a mainnet, the cost is 0.0040 times the native token's price in dollars, per vault per month, at 1 gwei. The relayer pays this gas for every vault it serves, so the relayer's cost per vault is the same number; a subscription or payee fee has to cover it.

## 5. Bond economics

### The rule today

A payee's instant capacity is its bond, shared by every Holdfast customer, over a trailing window. The window counts 31 daily buckets, so the bond must cover 30 to 31 days of instant inflow.

**New finding:** because of the 31 buckets, two payments exactly 28 or 30 days apart both count. A biller whose customers all pay on the same date can need up to **2x** a month's inflow after a 28- or 30-day month. Spread payments need about 1.03x. This is now in [threat-model.md](threat-model.md).

### Three payees under today's rule (illustrations)

| Payee (illustration) | Customers x monthly bill | Monthly instant inflow | Bond for all-instant (spread / same day) | Capital cost at 5% a year (illustration) |
|---|---|---|---|---|
| Corner pharmacy | 300 x $60 | $18,000 | $18,600 / $36,000 | $930 / $1,800 |
| Small supplier | 40 x $2,500 | $100,000 | $103,333 / $200,000 | $5,167 / $10,000 |
| Utility-like biller | 20,000 x $80 | $1,600,000 | $1,653,333 / $3,200,000 | $82,667 / $160,000 |

The yield cost is small: about 0.4% to 0.8% of instant inflow a year at the assumed 5%. The real problems are that the lump grows with every new Holdfast customer, it stays locked 30 days after the payee decides to leave, and on testnet one arbiter key can slash it.

With a smaller bond, only part of the inflow goes instant (spread payments, first come first served): a $10,000 bond covers 54% of the pharmacy's payments, 10% of the supplier's and 0.6% of the biller's. Everything else still arrives, one recall window later.

### Options checked

Rejection rule: drop any option that lets someone holding a stolen or quantum-broken owner key create a new instant payee, or raise instant outflow, without the guardian getting a recall window to cancel it. Today's baseline already lets a thief register his own payee and pay it instantly up to the bond he posted himself; we treat "no more than his own slashable bond" as the bar.

| Option | Bond for pharmacy / supplier / biller (illustrations) | Verdict |
|---|---|---|
| A. Keep the flat bond, sell it as a premium lane | payee's choice | Passes, no contract change. "Only for first payments" can't be enforced without new state. **Shipped as framing now.** |
| B-implicit. A payee becomes "known" after one released payment, and repeats skip the bond | $1,860 / $5,167 / $33,067 | **Rejected.** A thief pays his own payee $0.01, waits one window, then pays up to the whole instant cap with no further window |
| B-explicit. The owner trusts a payee; it takes effect one recall window later; repeats skip the bond | same as above | Passes the owner-key rule, but drops the global cap per payee, so a bonded payee that turns scammer, or Q-Day, is no longer bounded by bonds |
| C. Bond multiplier by payee category | $4,650 / $51,667 / $82,667 (x4, x2, x20) | Passes only after the arbiter is a multisig and raises are timelocked at least 90 days; otherwise one arbiter key loosens every vault at once |
| D. One global multiplier (capacity = 10x bond) | $1,860 / $10,333 / $165,333 | **Rejected.** A thief self-registers and takes 10x his own bond instantly |
| E. B-explicit, but repeats count 1/10 against the bond | $3,534 / $14,983 / $195,093 | **Recommended design.** Passes, keeps a global cap of 10x bond per payee, keeps the bond as recourse for a known share |
| F. Capacity per customer and payee | $60 / $2,500 / $80 | **Rejected.** A bonded scammer takes a bond's worth from every customer |
| G. Shorter window for registered payees | n/a | **Rejected.** Shrinks the guardian's window for exactly the payee a thief controls |

What must hold for any trust design (from the threat check): trust is queued for a full recall window, alerts the guardian and names the payee, is refused while frozen, is tagged with the cancel epoch and checked at payment time (so a cancel-all, rescue or recovery kills every trust), binds an address (a rotated address is not trusted), and payments never create trust. In every option that passes, the owner's `instantCap` becomes the real limit on a stolen key, so it needs a trailing window first (today it can be spent twice across a period edge).

**Decision for this submission: no contract change.** The bond rule stays as deployed, the numbers above go in the docs, and the roadmap now starts with a trailing `instantCap` window, then option E. A smaller interim step (assistant payments to payees on the session's list count 1/10) was considered and left out: it changes the core bond invariant the day before the deploy and only helps bills the assistant pays.

## 6. Distribution

Stages, by channel type. We name no partners because we have none.

| Stage | Channel | Why they would care | What must be true first |
|---|---|---|---|
| 1 | Accounts-payable and B2B payment tools that already pay suppliers in stablecoins | Business email compromise is their customers' second-largest loss; a vault that holds new-account payments and an assistant that can't be talked into paying strangers is a feature they can sell | External audit; an SDK for the relayer and session grant; alerts beyond Telegram |
| 2 | Stablecoin wallets and exchanges, as an opt-in "protected savings" account | The Money Safe and Money Lock pattern, which customers in HK and SG already know; fewer scam complaints and refunds | Guardian pairing on two devices; push alerts; legal review of the non-custodial model |
| 3 | Payees bonding to be paid instantly | Faster settlement from every customer on Holdfast; this is the network effect | Option E, so bonds stay small; arbiter as a multisig with a public dispute window |
| 4 | Hong Kong and Singapore first | Regulators there already push locks and delays, and Hong Kong has licensed stablecoin issuers since 10 Apr 2026 | Legal review in both places; a licensed stablecoin instead of tUSD8 |

## 7. Path to mainnet

| Item | Status |
|---|---|
| Invariant and fuzz tests (7 invariants, 13 fuzz tests, 94 tests in total) | Done |
| CI on every push (contracts, relayer, alerts, agent, app) | Done |
| Out-of-app alerts: Telegram watcher for holds, session grants, settings and recovery | Done for one vault and one chat; phone push notifications planned |
| External audit | Planned |
| Slashing paid only to a vault that paid the payee, up to what it paid | Done (`slash(payee, vault, amount)`, tests in `Holdfast.t.sol`) |
| Arbiter as a multisig with a public dispute window | Planned (today one ECDSA key) |
| Guardian pairing on two devices | Done for setup, cancel-all, unfreeze and recovery: the guardian's phone makes its key from a `#pair` link and the owner pastes its fingerprint. To unfreeze, the owner signs on their phone and sends a link; the guardian's phone adds its signature |
| Trailing window for `instantCap` | Done (11 three-day buckets; no 30-day span can exceed the cap) |
| Owner-trusted payees with a cooling-off window (option E) | Planned |
| Post-quantum owner key (ML-DSA) | Planned |
| Unicode confusables table (TR39) for payee names | Planned (today an ASCII fold list that refuses other bytes) |
| A real, licensed stablecoin instead of tUSD8 | Planned |
| Legal review of the non-custodial model in Hong Kong and Singapore | Planned; needs legal review |

## 8. Public demand signals

Real posts where people ask for an undo, a delay, a lock or a trusted-payee list, or describe our scenario. All opened on 9 Dec 2026; quotes are copied exactly. Reddit was not reachable without a login, so none are from Reddit.

| Where, who, date | Quote | Link |
|---|---|---|
| Safe forum, Cal, 27 May 2025 | "As an individual, I'd like to prevent myself from moving funds instantly, while keeping the ability to make swaps without delay." | [thread](https://forum.safe.global/t/discussion-self-locked-assets-for-individuals/6563) |
| Safe forum, L1b3rty, 28 Jun 2025 | "It would be nice to have asimple timelock on top of my Safe as an additional security layer." | [thread](https://forum.safe.global/t/an-easy-to-use-timelock-for-the-safe-wallet/6624) |
| Ethereum Magicians, qiuyuning, 3 Jan 2023 | "Can you add a safe deposit box feature or firewall feature to the wallet" | [thread](https://ethereum-magicians.org/t/regarding-the-development-of-the-wallet-program-can-a-safe-deposit-box-feature-be-added/12404) |
| Safe forum, BumpyTale, 11 Mar 2024 | "the scammer generated an Ethereum address closely resembling a trusted address by changing a few characters." | [thread](https://forum.safe.global/t/arbitrum-safe-targeted-by-homograph-attack/4849) |
| MetaMask GitHub issue #39882, alecov, 6 Feb 2026 | "receive one gwei from a similar-looking address that closely resembles your destination." | [issue](https://github.com/MetaMask/metamask-extension/issues/39882) |
| Hacker News, mensetmanusman, 2 Jul 2023 | "has no undo button for fraud (which the elderly are extremely susceptible to)." | [comment](https://news.ycombinator.com/item?id=36562352) |
| Hacker News, lastofthemojito, 22 Oct 2024 | "get connected to someone "from the bank" and transfer money to an account in another country under the guise of "protecting it"" | [comment](https://news.ycombinator.com/item?id=41914813) |
| Hacker News, gregjor, 22 Oct 2024 | "ask if they can prevent or limit purchases of crypto and large transfers, especially transfers never authorized before." | [comment](https://news.ycombinator.com/item?id=41915145) |

These show the need exists. They are not customers and they say nothing about price.

## 9. What else exists

| Product | What it does | How Holdfast differs |
|---|---|---|
| Coinbase Vault | A 48-hour wait on withdrawals after email approval, optional co-signers; support can't skip the wait | Coinbase-only and inside a Coinbase account; no payee rules; Holdfast is a contract anyone can check, with a guardian key that survives Q-Day |
| Zodiac Delay Modifier for Safe | Queues module transactions behind a cooldown, with an optional expiry | Generic: no payee registry, no instant lane for verified payees, no quantum-safe veto; owners signing directly skip it unless the Safe has no owners |
| ERC-8238 "Coercion-Resistant Vault" (draft, Apr 2026) | Timelocked whitelist changes and per-token spending limits | A standard draft, not a product; closest to our roadmap option E. Worth tracking |

## 10. What we have not validated

- Nobody has told us they would pay. The prices above are proposals.
- We don't know how many small businesses pay suppliers in stablecoins today. We know the B2B volume ($36B a year, Artemis), not the number of payers.
- We don't know whether a real supplier would bond, at any size.
- The validation kit ([submission/validation-kit.md](../submission/validation-kit.md)) is how we plan to find out. Results go in the README only when they exist, including the people who said no.

## Sources

All checked on 9 Dec 2026.

| Claim | Figure | URL | Published |
|---|---|---|---|
| US losses, complaints, growth | $20.877B; 1,008,597; +26% | https://www.ic3.gov/AnnualReport/Reports/2025_IC3Report.pdf | Apr 2026 |
| Crypto-related losses | $11.366B; 181,565 complaints | same, p.52 | Apr 2026 |
| Losses aged 60+ | $7.748B; +59% | same | Apr 2026 |
| Crypto investment fraud | $7.228B | same, pp.10 and 53 | Apr 2026 |
| Business email compromise | $3,046,598,558; #2 after investment ($8,648,617,756) | same, p.7 | Apr 2026 |
| B2B stablecoin payments | $36B annualized, +315% YoY (Feb 2025, 20 companies) | https://about.artemis.ai/resources/what-are-stablecoins-used-for | 29 May 2025 (checked 10 Dec 2026) |
| On-chain scam revenue; impersonation growth | at least $14B, projected above $17B; more than 1,400% | https://www.chainalysis.com/blog/crypto-scams-2026/ | 13 Jan 2026 |
| Hong Kong deception, full year 2025 | 43,212 cases; about HK$8.1B | https://www.info.gov.hk/gia/general/202602/11/P2026021100763.htm | 11 Feb 2026 |
| Money Safe at all retail banks | by or before 31 Dec 2025 | https://www.hkma.gov.hk/eng/news-and-media/press-releases/2025/12/20251230-3/ | 30 Dec 2025 |
| Money Safe unlocking | face-to-face anti-scam verification; release within 3 working days | https://www.hkma.gov.hk/eng/smart-consumers/money-safe/ | page revised 22 Jul 2026 |
| Money Lock uptake | 78,000+ accounts; S$6.6B (Mar 2024) | https://www.mas.gov.sg/news/parliamentary-replies/2024/pq-on-srf-and-money-lock | 2 Apr 2024 |
| UK payment delay | up to 4 business days; in force 30 Oct 2024 | https://www.fca.org.uk/publication/finalised-guidance/fg24-6.pdf | 22 Nov 2024 |
| UK reimbursement, year one | £173m, 88% of in-scope losses | https://www.psr.org.uk/media/b50p3mlm/psr-2024-app-scam-performance-data-february-2026.pdf | Feb 2026 |
| UK reimbursement, latest | £316m to 31 Mar 2026 | https://www.psr.org.uk/information-for-consumers/app-scams-reimbursement-dashboard/ | updated 30 Jul 2026 |
| UK reimbursement cap | £85,000 per claim | https://psr.org.uk/media/e30pwlly/ps24-7-app-scams-maximum-level-of-reimbursement-policy-statement-oct-2024.pdf | Oct 2024 |
| UK cost split | 50:50 sending and receiving firm | https://www.psr.org.uk/media/xenefhgp/amended-specific-requirement-1-july-2024-corrected.pdf | Jul 2024 |
| EU Verification of Payee | euro-area firms by 9 Oct 2025, Art. 5c | https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32024R0886 | 13 Mar 2024 |
| Hong Kong stablecoin issuer licences | HSBC and Anchorpoint | https://www.hkma.gov.hk/eng/news-and-media/press-releases/2026/04/20260410-4/ | 10 Apr 2026 |
| EverSafe prices | $7.49 / $16.99 / $26.99 a month | https://www.eversafe.com/pricing/ | live page |
| Coinbase Vault | 48-hour wait after email approval; support can't bypass | https://help.coinbase.com/en/coinbase/getting-started/other/vaults-faq | live page |
| Zodiac Delay Modifier | cooldown and optional expiry on module transactions | https://github.com/gnosisguild/zodiac-modifier-delay | live repo |
| ERC-8238 draft | coercion-resistant vault | https://ethereum-magicians.org/t/erc-8238-coercion-resistant-vault/28130 | 2 Apr 2026 |
| Aevum gas price | 1 gwei, block 5,229,785 | `eth_gasPrice` on https://rpc-test.qday.info | read 9 Dec 2026 |
