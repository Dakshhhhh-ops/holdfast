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

Limit unknown (DoraHacks usually asks for a square logo and an optional banner). Use a crop of `app/screens/e2e-7-owner-pay-held.png` (the "undo until 14:32" card) as the banner if we have no logo. TODO: make a square logo.

## Tagline / one-liner ("Vision" on some versions of the form)

```
ECDSA proposes, a Lamport key vetoes: tUSD8 payments that survive Q-Day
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
A tUSD8 vault on Aevum where ECDSA keys propose, a Lamport guardian vetoes, and a recall window connects them. Bonded payees are paid instantly; anything else waits and can be undone. An AI bill-payer can be fooled without losing your money.
```
241 characters. Limit unknown.

If that field takes more, the longer version is the "Short description" section of `submission/buidl.md` (790 characters).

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
TODO: hosted app URL
```
Other team work in progress adds a GitHub Pages workflow (`.github/workflows/pages.yml`) and a Render blueprint (`render.yaml`) for the relayer. When the app is live, paste its URL here and check it on a phone, logged out. If hosting doesn't happen, link the Docker instructions in the repo (`docker-compose.yml`) because the starter kit accepts "a packaged Docker image".

## Demo video link

```
TODO: YouTube (unlisted is fine) or leave empty
```
The starter kit doesn't ask for an uploaded video; the top 5 present live. The pre-submit checklist still says "Demo video link works without login", so if we add one, test it in a private window. Plan: `submission/video-plan.md`.

## Social links

Leave empty unless we have a project account. Don't paste personal accounts we don't want public.

## Team

TODO: each member's name and DoraHacks handle, with roles. Everyone on the team has to be added to the BUIDL and registered for the hackathon (starter kit pre-submit checklist). Solo or 2 to 4 people, formed before the event.

| Name | DoraHacks handle | Role |
|---|---|---|
| TODO | TODO | TODO |

## Need teammates

**Off.**

## Contact (if asked)

TODO: email or Telegram handle for the organisers. QDay support runs on Telegram and Discord, so a Telegram handle is the most useful.

## After pressing submit

- [ ] BUIDL page shows "Aevum Builder Challenge #1" and both tracks.
- [ ] Open the BUIDL in a logged-out browser: description, GitHub link and demo link all work.
- [ ] If the status says "In review", nothing else is needed from us unless the organisers ask.
