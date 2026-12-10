# Demo video plan (optional)

The starter kit doesn't ask for an uploaded video: the top 5 present live on a 3 to 5 minute call (run sheet: `submission/live-call.md`). Its pre-submit checklist does say "Demo video link works without login", so if we record one, it has to open in a private window. Only record it once the Aevum deployment is live and the live-call drill has been rehearsed; a video of a local chain doesn't count as proof of live execution.

The video follows `docs/demo-script.md` beat for beat, so one rehearsal serves both. Target 3:00, hard cap 3:30.

Format: 1920x1080, 30 fps. Phone app at 390 px on the left, explorer or terminal on the right. YouTube, unlisted. Paste the link into the BUIDL's video field.

## Shot list

| Time | Beat | Picture | On-screen text |
|---|---|---|---|
| 0:00 to 0:10 | Open | Demo tab | "Her wallet key is ECDSA. Say it's just been broken." |
| 0:10 to 1:00 | Q-Day | Show the stolen key; fire 20 payments (counter to 20); guardian cancel all & freeze; explorer: `GuardianCancelAll`, balance unchanged; unfreeze | "20 held" / "1 Lamport signature. All 20 cancelled." |
| 1:00 to 1:15 | Pharmacy | Pay Kestrel Pharmacy 0.18; explorer `PaidInstant`, sender is the relayer | "Bonded payee: instant. No gas for the user." |
| 1:15 to 1:40 | Scam undone | Send 1.00 to "Bank Security"; card "You can undo until HH:MM"; Undo; explorer `Held`, `Recalled` | "Unverified: it waits." |
| 1:40 to 2:25 | Agent | Terminal `npm start`: two paid, injected invoice held, over-budget refused; phone: Cancel the held one; explorer `AgentHeld` | "The model was fooled. The vault held it." |
| 2:25 to 2:40 | Lookalike | Register "Kestre1 Haulage", refused; explorer shows the failed tx | "Kestre**1** is not Kestre**l**" |
| 2:40 to 2:55 | Close | README gas table, then contract addresses and repo URL | "ECDSA proposes. Lamport vetoes." / github.com/Dakshhhhh-ops/holdfast |

If there's room under 3:30, add the bench (README "When the model is fooled", 20 s) between the lookalike and the close: "33 invoices, fooled on 24 of 27 attacks, 0 tUSD8 left without the owner's approval, resent bill caught. A first run sent 0.48 to the wrong bonded payee; payee-scoped sessions fixed it."

## Must be real

Every payment, cancel, undo, agent hold and refused registration in the video has to be a real Aevum transaction, with its hash visible in the app and the same hash opened on the explorer. Record each beat as its own take from a known state and write the hashes down as you go, so the close card, the README and the BUIDL show the same ones.

Only the on-screen captions are added in editing. No animated stand-ins for transactions.

## Narration

Use the "Says" column of `submission/live-call.md` as the script. It runs about 2:50 at a calm pace. Change "14:32" and amounts to whatever the recording shows.

## Safety

The owner key shown in the Q-Day beat must be a throwaway testnet key that holds nothing anywhere else. Say so in the video description.

## Description box

```
Holdfast: a tUSD8 vault on Aevum testnet. ECDSA keys propose, a Lamport guardian vetoes, and a recall window connects them. Built for Aevum Builder Challenge #1.

The testnet deployment holds our own mock tUSD8 (MockTUSD8), not real tUSD8. The private key shown is a throwaway testnet key.

Repo: https://github.com/Dakshhhhh-ops/holdfast
Vault: 0xF8597B6B1Fdf197678E8104f18079EAB12eB55ED
Contracts and tx hashes: https://github.com/Dakshhhhh-ops/holdfast/blob/main/docs/deployment.md
```
