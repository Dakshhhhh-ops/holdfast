# Holdfast

A payment vault where money to known, bonded payees goes through at once, money to anyone else waits in a short undo window, and a family member can cancel everything with a key that a quantum computer can't forge.

Built on the Aevum testnet for the Aevum Builder Challenge #1.

## The problem

In 2024, people aged 60 and over reported losing **$4.885 billion** to online fraud in the US, across 147,127 complaints. Business email compromise, where someone poses as a supplier or a boss and asks for a payment to a new account, cost another **$2.77 billion**. Both figures come from the FBI's [2024 Internet Crime Report](https://www.ic3.gov/AnnualReport/Reports/2024_IC3Report.pdf) (60+ losses in the Elder Fraud section, BEC in the crime type table).

Most of these losses share a shape. The victim is talked into sending money to an account they have never paid before, usually in a hurry, and by the time anyone notices, the money is gone. Bank transfers have some friction and some chance of a reversal. A crypto transfer has neither. A wallet signature is final.

The usual fixes don't fit this person. Multisig asks a 75-year-old to coordinate two signers for every pharmacy bill. Spending limits stop the scam and the rent payment alike. Warnings get clicked through, because the scammer on the phone told them to click through.

There is a second, slower problem. Every wallet today is an ECDSA key. On the day a large enough quantum computer exists (call it Q-Day), anyone who can see a public key can work out the private key. A safety feature that is itself protected by ECDSA stops helping on that day.

## How Holdfast works

Three small pieces.

**1. A registry of bonded payees.** A business (a pharmacy, a landlord, a supplier) registers a name and locks up a bond in tUSD8. Names are normalized before they are compared, so `Kestre1 Haulage` collides with `Kestrel Haulage` and is refused. A bonded payee can receive instant payments up to the size of its bond in any rolling 30-day window. If it turns out to be a scam, an arbiter can slash the bond to repay victims. Changing the payout address takes a public waiting period and has to be started from the old address, so a hacked email account can't redirect a supplier's payments.

**2. A vault with a recall window.** Each user's money sits in their own vault. When they pay someone:

- if the payee is bonded, has capacity left, and the user's own monthly instant limit allows it, the payment settles straight away;
- otherwise the payment is held. The user sees "This payee isn't verified. You can undo until 14:32" and a big Undo button. After the window passes, anyone can release it.

The user signs a message; a relayer submits it and pays gas, so the user never needs to hold the native token.

Settings follow one rule: making the vault safer takes effect immediately, making it looser waits for the recall window. A scammer who talks someone into "raising the limit" doesn't get the money any sooner.

**3. A cancel-only guardian with a quantum-safe key.** The user can name a guardian, say an adult child. The guardian's phone holds a Lamport key, a hash-based one-time signature. With one tap the guardian cancels every held payment and every pending settings change, and freezes the vault. The guardian cannot move money or change settings. If the owner's ECDSA key is stolen, by phishing today or by a quantum computer later, the guardian can still stop the drain, because nothing about a Lamport key can be derived from its public half.

## Payment decision flow

```mermaid
flowchart TD
    A["Owner signs Pay(to, amount, nonce, deadline)"] --> B["Relayer submits to the vault"]
    B --> C{"Vault frozen?"}
    C -- yes --> X["Revert: Frozen"]
    C -- no --> D{"Payee registered, bonded,<br/>not unbonding, not custodial?"}
    D -- no --> H["Held until now + recall window"]
    D -- yes --> E{"Amount within payee's<br/>remaining bond capacity?"}
    E -- no --> H
    E -- yes --> F{"Within owner's<br/>monthly instant cap?"}
    F -- no --> H
    F -- yes --> P["Paid instantly<br/>(capacity recorded in registry)"]
    H --> R{"What happens during the window?"}
    R -- "owner taps Undo" --> U["Recalled, money stays in vault"]
    R -- "guardian taps Cancel all" --> G["All held payments cancelled,<br/>vault frozen"]
    R -- "nothing" --> L["Anyone calls release(id), payee is paid"]
```

More detail: [docs/architecture.md](docs/architecture.md). What it does and doesn't stop: [docs/threat-model.md](docs/threat-model.md). Chain details: [docs/aevum.md](docs/aevum.md).

## Proof of live execution

All transactions are on the Aevum testnet. The demo video follows the same order: [docs/demo-script.md](docs/demo-script.md).

**Contracts**

| Contract | Address | Explorer |
|---|---|---|
| tUSD8 | TODO | TODO |
| PayeeBondRegistry | TODO | TODO |
| HoldfastFactory | TODO | TODO |
| HoldfastVault (demo user) | TODO | TODO |

**Demo beats**

| # | Beat | Tx hash | Explorer |
|---|---|---|---|
| 1a | Bank "security team" scam payment is held | TODO | TODO |
| 1b | Guardian cancels all and freezes, money stays in the vault | TODO | TODO |
| 2 | 18 tUSD8 to Kestrel Pharmacy settles instantly, gas paid by relayer | TODO | TODO |
| 3a | `Kestre1 Haulage` registration refused (`NameTaken`) | TODO | TODO |
| 3b | Address rotation without the old key fails | TODO | TODO |
| 4a | Q-Day: attacker with the owner key submits 20 payments, all held | TODO (first and last of 20) | TODO |
| 4b | One guardian tap cancels all 20 and freezes | TODO | TODO |
| 5 | Bonded scammer paid over its bond capacity is held | TODO | TODO |

## Quickstart

You need [Foundry](https://book.getfoundry.sh/) and Node 20 or later.

**Contracts**

```sh
cd contracts
forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.1.0 --no-git
forge test -vv
```

`lib/` is not committed, so the first command fetches the libraries. OpenZeppelin is pinned to v5.1.0 because Aevum runs the Shanghai EVM (no `TSTORE`/`MCOPY`, see [docs/aevum.md](docs/aevum.md)) and `foundry.toml` targets `shanghai`; newer OpenZeppelin releases add more Cancun-only code, and v5.1.0 is what the tests run against.

Every demo beat has a matching test: scam held then guardian cancel, bonded instant payment, lookalike refused, rotation rules, the 20-payment Q-Day drain, bond-cap overflow, settings tightening vs loosening, and Lamport bad-signature and one-time-key checks. `test/poc/` keeps the security-review attacks as regression tests.

**Keys**

All scripts read one root `.env` (gitignored). `node scripts/gen-keys.mjs` adds any missing keys and prints only addresses: `DEPLOYER_PK`, `RELAYER_PK`, `OWNER_PK` (vault signer), `PHARMACY_PK`, `HAULAGE_PK`, `NORTHGATE_PK`, `GUARDIAN_SEED`. Also set `RPC_URL`, `CHAIN_ID` and `TUSD8`.

**Whole thing locally (anvil + mock token + relayer + app + Playwright)**

```sh
(cd app && npm install) && (cd relayer && npm install)
node scripts/local-e2e.mjs
```

It uses fresh throwaway keys, deploys and seeds on a local Shanghai anvil, starts the relayer and the app, clicks through every demo beat plus undo, guardian cancel-all, approve unfreeze and rescue, and fails unless every step leaves a tx hash in the proof strip. Screenshots go to `app/screens/e2e-*.png`, hashes to `app/screens/e2e-results.json`. It writes `contracts/deployments.anvil.json` and `app/src/deployments.anvil.json` (both gitignored) and never touches the testnet files.

**Deploy to Aevum testnet**

The deployer needs tQDAY for gas and 3.7 tUSD8 (bonds 0.5 + 0.5 + 0.2, vault deposit 2.5; the Discord faucet gives 5). It sends each payee its bond and 0.01 tQDAY of gas, and the owner 0.01 tQDAY.

```sh
set -a; . ./.env; set +a
cd contracts
forge script script/Deploy.s.sol:Deploy --rpc-url $RPC_URL --broadcast --legacy
forge script script/Seed.s.sol:Seed --rpc-url $RPC_URL --broadcast --legacy
cd .. && node scripts/deployments.mjs    # writes app/src/deployments.json and app/src/abi/*.json
```

With `TUSD8` set, Deploy uses the real token; unset (or `0x0`) deploys `MockTUSD8`. The vault starts without a guardian; the app's "Set up guardian" step sets it on chain.

**Relayer**

```sh
cd relayer
npm install
node server.js                    # listens on :8787, reads RELAYER_PK/RPC_URL/CHAIN_ID from the root .env
```

`POST /execute {to, data}`. It serves only vaults the registry authorized (`registry.vaults`), only the vault functions in its allowlist, 30 requests a minute per vault and per IP, one transaction at a time. `GET /health` shows the relayer address, registry and selectors.

**App**

```sh
cd app
npm install
npm run dev
```

Optional `app/.env` (gitignored): `VITE_RELAYER_URL=http://localhost:8787` for gasless calls, and for the testnet demo `VITE_DEMO_OWNER_PK` / `VITE_DEMO_GUARDIAN_SEED` to prefill the seeded owner key and guardian seed in a fresh browser. Vite puts `VITE_*` values into the bundle, so only use these for the faucet-funded demo (beat 4 shows the owner key on screen anyway). Routes: `#owner`, `#guardian`, `#registry`, `#demo`. Open it in a phone-sized window.

## Honest limits

- **The arbiter is one key on testnet.** Slashing bonds, flagging address rotations and marking custodial payees all depend on it. A real deployment needs a multisig or a dispute process with its own delays, and even then slashing is after the fact.
- **The bond size is a guess.** "Instant up to your bond per 30 days" is a starting rule, not something we tested against real fraud data. Too small and honest businesses fall back to held payments; too large and only big firms can register.
- **Lookalike detection is ASCII only.** It folds case and common swaps (0/o, 1/l, i/l, 3/e, 5/s, 7/t, @/a, $/s, |/l, rn/m, vv/w), strips spaces, `-`, `.` and `_`, and refuses any other byte, so Cyrillic letters and invisible characters can't be used (and accented names need a plain spelling). A different but similar name (`Kestrel Hauliers`) still gets through, though it has to post its own bond.
- **The owner's instant cap is per calendar period.** `instantCap` resets at each 30-day period boundary, not on a rolling window, so a stolen owner key can pay bonded payees up to 2x the cap across a boundary (still only to bonded payees, each limited by its own rolling bond capacity).
- **Use a fresh recovery address.** `rescue()` only pays `recoveryAddress`; if that EOA has ever signed a transaction its public key is public and a Q-Day attacker could take what lands there. Use a never-used address or another Holdfast vault.
- **Mock-token bonds are free.** Locally (and on any deployment using `MockTUSD8`) anyone can mint, so a bond proves nothing. Only the real-tUSD8 deployment backs the bond claims.
- **A recall only helps if somebody notices.** If neither the owner nor the guardian looks during the window, the payment goes through. The window buys time, it doesn't make decisions.
- **Only the guardian is quantum-safe.** The owner, relayer, arbiter and payee keys are still ECDSA. The guardian can stop a drain after Q-Day, but there is no path yet to move funds to a fresh owner key without the guardian's cancel also catching that move. Moving the owner to ML-DSA (or another post-quantum scheme) is on the roadmap.
- **Lamport keys are one-time and large.** Each guardian action uses up a key and commits to the next one. A signature is 16 KB of calldata. That's fine for a rare emergency action and not for everyday signing.
- **Custodial payees get no instant lane.** Payments to an exchange deposit address always wait, even if the exchange registers, because the exchange can't tell which customer the money ends up with. This is deliberate and it does make paying yourself on an exchange slower.
- **The relayer is trusted for liveness, not for funds.** It can refuse to submit, but it can't forge an owner or guardian signature. If it is down, the owner can call the vault directly with gas.

## Roadmap

1. Post-quantum owner signatures (ML-DSA) so the owner key survives Q-Day too, not just the guardian.
2. A guardian-approved recovery path: freeze, then move funds to a new owner key that the guardian co-signs with a Lamport key.
3. Unicode confusables table (from Unicode TR39) for name normalization, done off-chain with an on-chain proof of the folded form.
4. Arbiter as a small multisig with a public dispute window before any slash.
5. Push notifications to the guardian when a payment is held.
6. Pull bond sizing from real payment volume per payee category rather than one flat rule.

## Layout

```
contracts/   Foundry project: registry, vault, factory, Lamport library, mock tUSD8
app/         Vite + React + viem, phone-first UI
relayer/     small Node server that submits signed calls and pays gas
docs/        architecture, threat model, demo script, Aevum chain notes
```
