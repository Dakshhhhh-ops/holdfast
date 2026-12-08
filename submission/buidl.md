# Holdfast

## Tagline

Stablecoin payments you can undo, guarded by a quantum-safe cancel key.

## Short description

Holdfast is a tUSD8 wallet on Aevum testnet. Payments to bonded, verified payees go through at once, up to the size of their bond. Every other payment waits in a recall window, and you can take it back. A separate guardian key, signed with a Lamport one-time signature, can cancel everything that is waiting and freeze the wallet. It can never move money.

## Full description

### The problem

A stablecoin transfer is final the second it lands. That is fine until someone calls your mother, says they are from her bank's security team, and talks her into sending her savings to a "safe account". There is no chargeback and no one to ring. The same finality makes a stolen private key a total loss: whoever holds the key can empty the wallet in one block.

Most wallets answer this with warnings. People click through warnings, especially when someone on the phone is telling them to.

There is a slower problem behind that one. Wallet keys today are ECDSA keys. If a large enough quantum computer turns up (people call that day Q-Day), anyone could derive a private key from a public key that has been seen on chain. Every "undo" or "freeze" feature that depends on an ECDSA signature fails on the same day.

### What Holdfast does

Holdfast changes when money leaves, not whether you can send it.

- **Known, bonded payees are paid instantly.** A shop or pharmacy registers a name and locks a tUSD8 bond. Payments to them settle immediately, as long as the total they have received through the instant lane in the last 30 days stays under their bond. If they turn out to be a scam, the bond can be slashed to repay people.
- **Everyone else waits.** A payment to an unknown address, or one bigger than the payee's remaining bond, is held inside your own vault for a recall window. The screen says, in plain words, "This payee isn't verified. You can undo until 14:32", with a big Undo button. When the window ends, anyone can release it.
- **Lookalike names are refused.** "Kestre1 Haulage" can't register next to "Kestrel Haulage". The registry folds common swaps (1 for l, 0 for o, 5 for s, and so on) before it checks a name.
- **Changing a payee's address is slow and public.** If a payee wants to move to a new address, the old key has to ask for it, and the change only happens after a delay that anyone can watch. A thief who only has the new address can't do it at all.
- **Loosening your own settings is slow too.** Lowering your instant limit or lengthening the recall window takes effect at once. Raising the limit or shortening the window waits out a full recall window first, so a thief can't switch the protection off and drain you in the same minute.
- **A post-quantum guardian.** You can name a guardian, such as a family member or a second device. The guardian holds a Lamport key: a hash-based one-time signature that stays safe even against a quantum attacker. One tap on "Cancel all & freeze" cancels every held payment and every pending settings change, and freezes the vault. The guardian can't send funds anywhere or change anything else. Each signature also commits to the guardian's next public key, so the key rotates after every use.

Payments are signed as EIP-712 messages and sent by a small relayer, so the person paying needs no gas token.

### How it works

Three contracts, all on Aevum testnet:

1. **PayeeBondRegistry** holds payee names, bonds and 30-day instant capacity. It normalises names to block lookalikes, handles delayed address rotation and unbonding, and lets an arbiter slash a bad payee's bond.
2. **HoldfastFactory** deploys one **HoldfastVault** per user.
3. **HoldfastVault** holds the user's tUSD8. `execute` takes a signed payment. If the payee is eligible and under both the payee's bond capacity and the owner's monthly instant cap, it pays at once. Otherwise it stores a pending payment with a release time. `recall` cancels a pending payment. `release` pays it out after the window. `guardianCancelAll` checks a 256-pair Lamport signature on chain (in `LamportLib`) and, if it matches the stored public key hash, cancels everything pending and freezes the vault.

The app is a phone-first React page with large type and one action per screen: Pay, Guardian, Registry, and a demo panel that runs each attack. Every transaction result shows its hash and a link to the Aevum explorer.

### What is live on Aevum

TODO: fill in after deployment.

- tUSD8 token: TODO
- PayeeBondRegistry: TODO
- HoldfastFactory: TODO
- Demo vault: TODO

Transactions from the demo, each with an explorer link:

| Demo step | What happens on chain | Tx |
|---|---|---|
| 1. Bank-security scam | Payment held, guardian cancels, funds stay in vault | TODO |
| 2. Pharmacy, 18 tUSD8 | Paid instantly, gas paid by relayer | TODO |
| 3. "Kestre1 Haulage" | Registration reverts with NameTaken; rotation without old key reverts | TODO |
| 4. Q-Day | Attacker with the owner key submits 20 payments, all held; one guardian signature cancels all 20 and freezes | TODO |
| 5. Bonded scammer | Payment above remaining bond is held, not paid | TODO |

The Foundry test suite covers each of these steps plus the Lamport checks (a bad signature reverts, and a used key can't be reused).

### Honest limits

- **Only the guardian is post-quantum.** The owner still signs with an ECDSA key. On Q-Day an attacker could forge owner payments. Holdfast's answer is that those payments sit in the recall window, where the Lamport guardian can cancel them. It does not stop an attacker from waiting for a release if the guardian is asleep.
- **Lamport signatures are large.** A cancel carries 512 hashes (16 KB of calldata) and costs far more gas than an ECDSA check. That is acceptable for a rare emergency button. It would not be acceptable for every payment.
- **The guardian key is one-time per use.** The app makes and stores the next key in the browser's localStorage. Lose that storage and you need the owner to set a new guardian.
- **The arbiter is trusted.** Slashing bonds, marking custodial payees and flagging rotations are done by one arbiter address in this version. A real deployment would need a dispute process or a multisig.
- **Lookalike checks are ASCII only.** Full Unicode confusables are not handled yet.
- **Delays are short for the demo.** Recall windows, rotation delays and unbond locks are set in seconds so judges can watch them run. Real values would be hours or days.
- **A bond limits damage; it doesn't prove honesty.** A scammer can post a bond. They can only take up to that bond through the instant lane, and the bond can be slashed.
- **The relayer is a single server.** If it is down, users can still call the vault directly but then need gas.
- **Testnet only.** Nothing here has been audited.

## Tech stack

- Solidity, Foundry (forge tests, deploy scripts)
- Aevum testnet, tUSD8 (ERC-20)
- EIP-712 typed signatures for payments, recalls, settings and unfreeze
- Lamport one-time signatures over keccak256, verified on chain
- React, Vite, viem (phone-first web app)
- Node + viem relayer for gasless submission

## Team

TODO: names, roles, contact

## Links

- Repo: https://github.com/Dakshhhhh-ops/holdfast
- Live demo: TODO
- Demo video: TODO
- Contract addresses: TODO (see "What is live on Aevum" above)
- Docs: https://github.com/Dakshhhhh-ops/holdfast/tree/main/docs
