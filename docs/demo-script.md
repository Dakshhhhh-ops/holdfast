# Demo script

Length: about 2 minutes 40 seconds. Five beats, each ends with a transaction hash on screen and a cut to the explorer.

## Setup

- **Phone A, "Mum"**: the owner. Holdfast app open on the owner screen. Vault funded with 1,000 tUSD8. The attack panel is a separate tab on this device.
- **Phone B, "Ravi"**: the guardian, her son. App open on the guardian screen. Lamport key already generated and its hash set on the vault.
- Both phones side by side in frame, or a screen recording of each laid out left and right.
- Laptop with the explorer open in a tab, for the cut after each hash.

Before recording:

- [ ] Kestrel Pharmacy registered with a bond, capacity bar not full.
- [ ] Kestrel Haulage registered.
- [ ] Northgate Supply Co registered with a small bond (TODO: confirm demo amount, e.g. 50 tUSD8).
- [ ] Recall window set short enough to show the countdown (TODO: demo value, e.g. 10 minutes).
- [ ] Relayer running, `/health` returns the vault selectors.
- [ ] Vault not frozen, no held payments.
- [ ] Attack panel sends failing transactions with a fixed gas limit so the revert lands on chain with a hash (TODO: confirm with app).

## Cold open (0:00–0:12)

**Screen:** Phone A, owner home screen, balance 1,000 tUSD8.

**Narrator:** "In 2024, Americans over sixty reported losing four point nine billion dollars to online fraud. Most of it went out as one payment, to a new account, while someone on the phone said hurry. Holdfast is a vault built around that moment."

## Beat 1: the bank-security scam (0:12–0:45)

**Narrator:** "Mum gets a call from her bank's 'security team'. They say her account is compromised and she needs to move 400 to a safe address."

1. Phone A: tap **Pay**.
2. Tap **Paste address**, paste the scammer's address. Type `400`. Tap **Send**.
3. Result card appears: "This payee isn't verified. You can undo until 14:32." Countdown running, big **Undo** button.

**Narrator:** "That address isn't a registered payee, so the money doesn't leave. It waits. She can undo, and so can Ravi."

4. Hold on the tx hash under the card for one second. (Beat 1a hash.)
5. Phone B: the held payment shows up in Ravi's list: 400 tUSD8 to `0x…`, releases 14:32.
6. Ravi taps **Cancel all & freeze**. Button shows "Signing…" then the result.

**Narrator:** "Ravi doesn't need to know the details. One tap cancels every held payment and freezes the vault. That signature is a Lamport signature, made of hashes. A quantum computer can't fake it."

7. Phone A refreshes: balance back to 1,000, payment marked Cancelled.
8. **Screen:** guardian result card with tx hash. Cut to explorer: `GuardianCancelAll(1)` event. (Beat 1b hash.)

*Off camera, before beat 2: owner taps **Unfreeze** on Phone A.*

## Beat 2: the pharmacy, instantly (0:45–1:05)

**Narrator:** "Holdfast isn't meant to slow down normal life. Her pharmacy is a registered payee that has posted a bond."

1. Phone A: tap **Pay**, pick **Kestrel Pharmacy** from the payee list. Type `18`. Tap **Send**.
2. Result card: "Paid instantly to Kestrel Pharmacy ✓".

**Narrator:** "Eighteen tUSD8, settled in one block. She paid no gas; the relayer did. Kestrel can receive up to the size of its bond this month, and the bar shows how much is left."

3. Briefly show the Registry screen: Kestrel Pharmacy, bond, capacity bar dropped by 18.
4. **Screen:** tx hash. Cut to explorer: `PaidInstant` event, `from` is the relayer. (Beat 2 hash.)

## Beat 3: the lookalike (1:05–1:30)

**Narrator:** "Scammers love names that look right. Watch what happens when someone tries to register 'Kestre-one Haulage'."

1. Phone A: switch to the **Attack panel** tab.
2. Tap **Register "Kestre1 Haulage"**.
3. Result: "Refused: name taken". Show the hash.

**Narrator:** "The registry folds lookalike characters before it compares names. Kestre-one with a one is the same name as Kestrel with an L, so it's refused on chain."

4. Tap **Rotate Kestrel Haulage's address (without old key)**.
5. Result: "Refused: not the payee". Show the hash.

**Narrator:** "And you can't quietly change where Kestrel Haulage gets paid. Only the current address can start a change, and even then the change waits in public before it takes effect."

6. **Screen:** both failed tx hashes. Cut to explorer: failed tx with revert reason `NameTaken`. (Beat 3a and 3b hashes.)

## Beat 4: Q-Day (1:30–2:05)

**Narrator:** "Now the worst case. A quantum computer works out Mum's private key from her public key. The attacker can sign anything she can."

1. Attack panel: tap **Show owner key**. The private key appears on screen in red.
2. Tap **Drain: 20 payments**. A counter ticks 1…20, each line a tx hash.

**Narrator:** "Twenty payments to the attacker, all properly signed. None of them are paid. Every one is waiting."

3. Phone B: Ravi's list fills with 20 held payments.
4. Ravi taps **Cancel all & freeze**.

**Narrator:** "One tap. All twenty cancelled, vault frozen. The attacker has her key, but not Ravi's, and his key is a hash-based one-time key that is replaced with a fresh one every time he uses it."

5. Attack panel: tap **Drain** again. Result: "Refused: vault frozen".
6. **Screen:** Ravi's result card, "Cancelled 20 payments". Cut to explorer: `GuardianCancelAll(20)`. (Beat 4b hash. Beat 4a: first and last drain hashes.)

*Off camera, before beat 5: owner taps **Unfreeze**.*

## Beat 5: the bonded scammer (2:05–2:30)

**Narrator:** "What if a scammer pays for a bond, so they look verified? Northgate Supply Co has posted a 50 tUSD8 bond."

1. Phone A: **Pay**, pick **Northgate Supply Co**, type `200`, tap **Send**.
2. Result card: "This payment is more than this payee's bond covers. You can undo until 14:41."

**Narrator:** "A bonded payee can only receive instantly up to its bond, across everyone, over thirty days. Two hundred is more than that, so it waits like any stranger's payment. And the bond can be slashed to pay victims back."

3. **Screen:** tx hash. Cut to explorer: `Held` event. (Beat 5 hash.)

## Close (2:30–2:40)

**Screen:** README "Proof of live execution" table, all rows filled.

**Narrator:** "Known payees, instantly. Everyone else, with time to undo. And a guardian whose key still works after Q-Day. Every transaction you saw is on the Aevum testnet, linked in the README."

## Recording notes

- Read each hash's first and last four characters aloud only if the cut to the explorer is too fast to read.
- Fill in the README table from the hashes shown in each beat, in the same order.
- If the relayer is slow, cut the wait; never fake a result screen.
- The button labels above follow SPEC.md. TODO: check them against the final app before recording.
