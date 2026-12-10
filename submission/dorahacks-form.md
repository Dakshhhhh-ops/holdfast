# DoraHacks "Submit BUIDL" paste sheet

Go to https://dorahacks.io/hackathon/qday, Submit BUIDL. Fill the fields below in order, then pick the hackathon tracks and press submit. Deadline 11 Dec 2026, 08:00 UTC (16:00 HKT). The starter kit says portals get slow at the end, so submit at least a few hours early and edit afterwards if DoraHacks allows it.

**About the limits.** DoraHacks doesn't publish its form limits, and its pages refuse automated reads, so I couldn't check them. Where a limit is listed below as "unknown", the text has been kept short enough that it should fit anyway. If a field rejects the text, use the shorter fallback given for it. The only published number I found is 1,200 characters for extra questions an organiser adds to the form (MLH's DoraHacks guide). If this hackathon's form has such questions, keep each answer under 1,200 characters.

Character counts were measured with `wc -m`.

---

## BUIDL name

```
Holdfast
```
8 characters. Limit unknown.

## Logo / cover image

Limit unknown (DoraHacks usually asks for a square logo and an optional banner). Use a crop of `app/screens/e2e-7-owner-pay-held.png` (the "undo until 14:32" card) as the banner if we have no logo. Square logo: [square logo file, not made yet].

## Tagline / one-liner ("Vision" on some versions of the form)

```
ECDSA proposes, a Lamport key vetoes: payments to a new payee wait for a veto that still works after Q-Day
```
71 characters (target was 80 or fewer). Limit unknown.

## Tracks to select

Select both:

- [ ] **Confirmation of Payee** (bonded payee registry, lookalike names refused, slow public address changes, ERC-8004 link)
- [ ] **Decentralized Payments** (the vault, recall window, Lamport guardian, gasless relayer)

Don't add "Native AI Assistants" unless the form allows more than two tracks and the organisers say tracks don't split the scoring. The starter kit ranks overall, not per track, so two accurate tracks are enough.

## Tags

Pick in this order until the form stops accepting them (the maximum is unknown):

```
Aevum, QDay, Post-Quantum, Stablecoin, Payments, Security, AI Agents, ERC-8004, Lamport, Solidity
```

## Short description

If the form has a short summary field separate from the full description, paste this:

```
ECDSA proposes, Lamport vetoes. A tUSD8 vault on Aevum where any ECDSA key can only propose a payment to a new payee, and a guardian's quantum-safe Lamport key cancels everything waiting. Two models fell for 24 and 23 of 27 fake invoices; 0 tUSD8 left without the owner's approval.
```
281 characters. Limit unknown.

If that field takes more, the longer version is the "Short description" section of `submission/buidl.md` (676 characters).

## Full description (markdown)

Paste everything in `submission/buidl.md` from the heading `### The problem` down to the end of the `### Limits` list (the whole "Full description" section), then the "Tech stack" list.

- The "Full description" section is 16,423 characters. Limit unknown. DoraHacks descriptions are long-form markdown and BUIDLs of this length are common, but if the editor cuts it off, drop these sections in this order and link to the repo instead: "Judging criteria: where to look", then "How it works", then the bench's per-family table (keep the bullet list under it).
- Before pasting, replace every TODO in "What is live on Aevum" with real addresses and tx hashes, or delete the TODO rows. Don't submit with TODOs showing.
- Check the tables render in the DoraHacks preview. If they don't, keep the gas table and turn the others into bullet lists.

## GitHub

```
https://github.com/Dakshhhhh-ops/holdfast
```
Public as of 9 Dec (checked with `gh repo view`). Open it in a logged-out browser once more before submitting.

## Project website / demo link

```
https://dakshhhhh-ops.github.io/holdfast/
```
Live since 10 Dec: GitHub Pages on Aevum with the relayer on Render, so every button sends a real, gasless transaction (checked: a $0.01 payment was held with a 5-minute undo). The demo vault's owner key and guardian seed are shared on purpose (test money only), so someone before you may have frozen, rescued or spent it. If it shows frozen or empty, message us and we reset it with `node scripts/demo-vault.mjs --reset`: a fresh vault with the same payees, live a few minutes later. We check it each morning from 12 to 14 Dec. The proof transactions above stay valid either way. The test money is our own MockTUSD8, so don't describe it as moving real tUSD8.

For a judge with no time: https://dakshhhhh-ops.github.io/holdfast/#live runs the whole attack live with one button and links every transaction.

## Demo video link

```
{DEMO_VIDEO_URL}
```
YouTube, unlisted. Leave the field empty if we don't record one.
The starter kit doesn't ask for an uploaded video; the top 5 present live. The pre-submit checklist still says "Demo video link works without login", so if we add one, test it in a private window. Plan: `submission/video-plan.md`.

## Social links

Leave empty unless we have a project account. Don't paste personal accounts we don't want public.

## Team

The repo lists one member (`submission/buidl.md` "Team"). Add any teammates before submitting. Everyone on the team has to be added to the BUIDL and registered for the hackathon (starter kit pre-submit checklist). Solo or 2 to 4 people, formed before the event.

| Name | DoraHacks handle | Role |
|---|---|---|
| Daksh (GitHub Dakshhhhh-ops) | [your DoraHacks handle] | Contracts, relayer, app, agent and bench |

## Need teammates

**Off.**

## Contact (if asked)

Telegram: [your Telegram handle]
Email: [your contact email]

QDay support runs on Telegram and Discord, so a Telegram handle is the most useful.

## After pressing submit

- [ ] BUIDL page shows "Aevum Builder Challenge #1" and both tracks.
- [ ] Open the BUIDL in a logged-out browser: description, GitHub link and demo link all work.
- [ ] If the status says "In review", nothing else is needed from us unless the organisers ask.
