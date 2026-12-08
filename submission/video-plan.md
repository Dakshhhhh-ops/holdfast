# Holdfast demo video plan

Optional. The official rules ask for no video upload; the top five demo live on a call, which is scripted in `docs/demo-script.md`. Use this plan only if we decide to record a walkthrough as well. It does not cover the bill-pay agent beat; take that from the live script.

Target length: 2:30 to 3:00. Narration below runs about 2:45 at a calm pace.

**Length rule:** unknown. The CompeteHub listing for Aevum Builder Challenge #1 asks for "a video pitch, demo, and project documentation" but gives no length. The DoraHacks page itself (dorahacks.io/hackathon/qday) refuses automated fetches, so check its Details / Submission tab by hand before upload. If it names a cap under 2:30, cut beat 5 first, then the close.

Format: 1920x1080, 30 fps. The app is phone-first, so show it in a phone frame on the left with the explorer or an explainer on the right. Upload to YouTube (unlisted is fine) and paste the link into the BUIDL.

## Hook (0:00 to 0:08)

Cold open, no logo, no music for the first two seconds.

Picture: a terminal or the app's settings screen. The full owner private key is typed or revealed on screen, highlighted. Text overlay: **"Here is my private key."** Then, at about 0:04: **"Watch someone try to use it."**

Safety: use a fresh testnet-only key made for this video. It must never hold anything outside Aevum testnet. Say so in the video description.

This same key is used by the "attacker" in beat 4, so the payoff lands.

## Shot list

| Time | Beat | Picture | Real or animated | On-screen text |
|---|---|---|---|---|
| 0:00 to 0:08 | Hook | Owner private key revealed | Real screen (app or terminal) | "Here is my private key." / "Watch someone try to use it." |
| 0:08 to 0:20 | Problem | Phone call icon, "bank security" caller ID, then wallet balance | Animated | "Stablecoin payments are final." |
| 0:20 to 0:50 | Beat 1: scam held, guardian cancels | Mum pays 1.00 tUSD8 to "Bank Security". Result card: "This payee isn't verified. You can undo until HH:MM." Cut to guardian screen, tap "Cancel all & freeze". Cut to explorer showing the guardianCancelAll tx and vault balance unchanged | Real screen recording, real tx | "Held for 2:00" countdown, then tx hash in a lower third |
| 0:50 to 1:05 | Beat 2: pharmacy instant | Pay Kestrel Pharmacy 0.18 tUSD8. Card: "Paid instantly to Kestrel Pharmacy". Explorer tx, sender shown as relayer | Real screen, real tx | "Bonded payee: instant." / "No gas paid by the user." |
| 1:05 to 1:25 | Beat 3: lookalike + rotation | Registry: try to register "Kestre1 Haulage", revert NameTaken. Then attempt rotation from a key that isn't the payee's, revert | Real screen, real reverted txs on explorer | "Kestre**1** ≠ Kestre**l**" with the 1 highlighted / "Rejected on chain" |
| 1:25 to 1:40 | Beat 4a: Lamport explainer | Hash chain idea: 256 pairs of secrets, each hashed. Signing reveals one secret per bit. Quantum computers break ECDSA, not hashes. Next key committed with each use | Animated (10 to 15 s, keep it simple) | "Lamport signature: hashes only" / "One-time key, rotates after each use" |
| 1:40 to 2:05 | Beat 4b: Q-Day drain | Attack panel: "Attacker with owner key" sends 20 payments. Guardian screen fills with 20 held items. One tap. Explorer: single guardianCancelAll tx, GuardianCancelAll event, vault frozen | Real screen, real txs. Speed up the 20 sends 4x, keep the tap at 1x | "20 payments held" counter, then "1 signature. All 20 cancelled." |
| 2:05 to 2:25 | Beat 5: bonded scammer over bond | Registry shows scammer's capacity bar near empty. Pay Northgate 0.50 against its 0.20 bond. Card: held, with undo time | Real screen, real tx | "Bond left: X tUSD8" / "Over bond: held" |
| 2:25 to 2:45 | Close | Grid of every tx hash from the video, then contract addresses, then repo URL | Real hashes, composed as a still | "Aevum testnet. Every tx above is real." / github.com/Dakshhhhh-ops/holdfast |
| 2:45 to 2:50 | End card | Name and one line | Still | "Holdfast. Payments you can take back." |

## Must be real screen recording

Judges score proof of live execution, so none of these can be mocked:

- Every payment, recall, cancel and release in beats 1, 2, 4 and 5, with the tx hash visible in the app and the same hash opened on the Aevum explorer.
- The reverted registration and reverted rotation in beat 3, shown on the explorer (or the wallet error with the revert reason if the explorer doesn't list reverts).
- The GuardianCancelAll event and the vault's frozen state after beat 4.
- The vault balance before and after beat 1, to show the money never left.
- Contract pages for the registry, factory and vault on the explorer (a quick scroll, 2 to 3 seconds).

Record each beat as its own take, starting from a known state. Keep the raw takes and write every tx hash into a text file as you go, so the close card and the BUIDL page use the same hashes.

## Can be animated

- The problem setup (phone call, "bank security").
- The Lamport explainer: pairs of secrets, hashes, reveal one per bit, next key commitment.
- A 5-second architecture strip if time allows: app, relayer, vault, registry, guardian. Only if the video is under 2:40 without it.
- Lower thirds, counters, the "1 vs l" highlight.

## Narration script

Plain, spoken, no jargon unless explained. About 360 words.

> Here is my private key. I'm putting it on screen. In a minute you'll watch someone use it to try to drain this wallet, and fail.
>
> This is Holdfast, a stablecoin wallet on Aevum testnet. Crypto payments are final. That's great until a scammer phones your mum pretending to be her bank. So Holdfast changes when money leaves.
>
> She's told to move her savings to a safe account. She pays five hundred tUSD8. Holdfast doesn't know this address, so the money stays in her own vault for a recall window. The screen tells her, in plain words, that she can undo it until two thirty-two. Her son is her guardian. He taps Cancel all. Here's that transaction on the Aevum explorer. The money never left.
>
> Now a normal day. She pays Kestrel Pharmacy eighteen tUSD8. The pharmacy has locked a bond in the registry, so this goes through at once. She paid no gas. Our relayer sent it.
>
> Scammers copy names. Someone tries to register Kestrel Haulage with a one instead of an L. The registry refuses it. They try to point the real payee at their own address without the old key. That reverts too.
>
> Now the bad day. Remember that key? Say a quantum computer cracked it. The attacker signs twenty payments to themselves. Every one is held, because none of them go to a bonded payee. The guardian doesn't use the same kind of key. It holds a Lamport key, built only from hashes, which quantum computers don't break. One signature, checked on chain, cancels all twenty and freezes the wallet. The guardian can stop money. It can never move it.
>
> Last one. A scammer posts a small bond to look legit. They can only take that much through the instant lane. This payment is bigger than what's left of their bond, so it's held. And the bond can be slashed to pay people back.
>
> Every step you saw is a real transaction on Aevum testnet. The hashes and contract addresses are in the description, and the code is on GitHub. Holdfast. Payments you can take back.

Adjust "five hundred" and "two thirty-two" to match what the recording actually shows.

## Thumbnail

A phone screen, slightly angled, showing the held-payment card with a large red **Undo** button. Behind it, blurred, a line of a private key. One line of text, big, top left: **"Here's my private key."** Small bottom right: "Aevum testnet". No faces needed, no logos other than a small Holdfast wordmark. High contrast, readable at 320 px wide.

## Description box (paste into YouTube)

Holdfast: stablecoin payments you can undo, with a quantum-safe cancel key. Built for Aevum Builder Challenge #1.

The private key shown in this video is a throwaway testnet key. Never put real funds on it.

- Repo: https://github.com/Dakshhhhh-ops/holdfast
- Contracts: TODO
- Tx hashes from each step: TODO
