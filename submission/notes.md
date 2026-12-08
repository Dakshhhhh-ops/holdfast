# Notes on the BUIDL write-up

## What the past winners' write-ups have in common

DoraHacks BUIDL pages themselves block automated reads, so these patterns come from the organisers' winner announcements and the one-line summaries they quote.

- One named pain point, said in the first line. PUBSTACK is "for content creators" and removes gas. Gasorin fixes "paying gas in USDC". None of them open with a vision statement.
- A concrete number where one exists. MorphPay leads with "five chains in 8 to 20 seconds". Holdfast's equivalents: 0.18 tUSD8 paid instantly, 20 drains cancelled by one signature, 16 KB Lamport signature.
- The exact primitives named (CCTP V2, Circle Paymaster, ERC-1155, LayerZero). Judges in sponsor-run events check that the sponsor's stack is really used. For us that means Aevum testnet, tUSD8 and the explorer links, up front.
- The full user flow, start to end. Gatee describes ticketing from issue to on-site QR check-in. Our "How it works" plus the five-step tx table does the same job.
- Short sections with plain headings. No long feature lists without context.

What I changed in buidl.md because of this: the problem is one specific scam, the numbers from the demo are in the text, the "What is live on Aevum" table is near the top of the technical part, and the limits are stated openly because the judging includes safety.

## References

1. MorphPay, Circle Developer Bounties Group 1 winner (multi-chain payments): https://dorahacks.io/buidl/30409
2. PUBSTACK, Circle Developer Bounties Group 1 winner (gas-free creator payments): https://dorahacks.io/buidl/32400
3. Gatee, Circle Developer Bounties Group 1 winner (USDC ticketing via CCTP): https://dorahacks.io/buidl/32415
4. Gasorin, Circle Developer Bounties Group 1 winner (pay gas in USDC): https://dorahacks.io/buidl/32414
5. Senja, Kaia Stablecoin Summer Hackathon winner on DoraHacks (stablecoin lending, not payments): https://dorahacks.io/hackathon/kaia-stablecoin-summer/buidl

Winner announcements used:
- Circle Developer Bounties Group 1 recap: https://www.odaily.news/en/post/5207505
- Kaia Stablecoin Summer Hackathon recap: https://www.odaily.news/en/post/5173453

Hackathon facts:
- CompeteHub listing for Aevum Builder Challenge #1: https://www.competehub.dev/en/competitions/dorahacksqday
