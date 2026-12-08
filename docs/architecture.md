# Architecture

Holdfast has four contracts, a phone-first web app and a small relayer. Exact function signatures live in `contracts/src`; this page explains what each part is for and how they fit.

```
            owner phone                 guardian phone
          (ECDSA key, signs          (Lamport key in browser,
           EIP-712 messages)           cancel-only)
                  \                      /
                   \   signed calldata  /
                    v                  v
                 relayer (pays gas, allowlist)
                           |
                           v
   HoldfastFactory --deploys--> HoldfastVault (one per user) --reads/records--> PayeeBondRegistry
                                       |                                              |
                                       +-------------- tUSD8 (ERC-20) ----------------+
```

## Contracts

### PayeeBondRegistry

Keeps the list of payees that can receive instant payments, and limits how much they can receive.

| Function | Who | What it does |
|---|---|---|
| `register(name, bond)` | anyone | Pulls `bond` tUSD8 (approve first). Reverts `NameTaken` if the normalized name is taken, `AlreadyRegistered` if the address already has a name. |
| `normalize(name)` | view | Lowercases ASCII, maps `0→o 1→l 3→e 5→s 7→t @→a $→s \|→l`, strips space, `-`, `.`, `_`, returns keccak256 of the result. |
| `instantCapacity(payee)` | view | Bond minus instant inflow over the trailing window. |
| `isInstantEligible(payee, amount)` | view | Registered, bond > 0, not unbonding, not custodial, and `amount <= instantCapacity`. |
| `recordInstant(payee, amount)` | allowlisted vaults | Adds to the payee's inflow for the current bucket. |
| `requestRotation(newAddr)` | current payee address | Starts an address change, `eta = now + rotationDelay`. Emits `RotationRequested(name, old, new, eta)`. |
| `executeRotation()` | current payee address | Completes it after `eta`. |
| `flagRotation(payee)` | arbiter | Cancels a pending rotation. |
| `requestUnbond()` / `completeUnbond()` | payee | Instant eligibility ends at request; bond returns after `unbondLock`. |
| `slash(payee, to, amount)` | arbiter | Sends part of the bond to a victim. |
| `setCustodial(payee, bool)` | arbiter | Custodial payees never get the instant lane. |
| `setVault(vault, bool)` | registry owner | Allows a vault (or the factory's vaults) to call `recordInstant`. |

`rotationDelay`, `unbondLock` and `window` are constructor arguments so the demo deployment can use seconds instead of days.

**Storage**

- `_payees[id]`: `{name, addr, bond, registeredAt, unbondAt, custodial}`, keyed by `id = normalize(name)`. Keying by the normalized name is what makes lookalikes collide.
- `idOf[address]`: reverse lookup, one name per address.
- `rotations[id]`: `{newAddr, eta}`.
- `_inflow[id]`: a ring buffer of 30 buckets `{amount, epoch}`. Bucket length is `window / 30` (one day when `window` is 30 days). A bucket whose epoch is 30 or more buckets old counts as zero, so old inflow drops out without a cleanup transaction. The trailing window is accurate to within one bucket.
- `vaults[address]`: who may call `recordInstant`.

### HoldfastVault

One per user. Holds the user's tUSD8 and decides, per payment, whether to pay now or hold.

- `owner` is an EOA whose only job is to sign EIP-712 messages. Anyone may submit them, which is what lets the relayer pay gas.
- `execute(Pay, sig)`: reverts `Frozen` if frozen. Pays instantly if the registry says the payee is eligible and the vault's monthly instant spend stays under `instantCap`; calls `registry.recordInstant`; emits `PaidInstant`. Otherwise creates a pending payment with `releaseAt = now + recallWindow` and emits `Held(id, to, amount, releaseAt)`.
- `release(id)`: anyone, after `releaseAt`, if not cancelled and not frozen. Emits `Released`.
- `recall(id)`: owner, by signature or directly. The payment is cancelled and the money never left the vault. Emits `Recalled`.
- Settings `instantCap`, `recallWindow`, `guardianPkHash`. A lower cap or a longer window applies at once. A higher cap, a shorter window, or a guardian change goes into a pending change with `eta = now + recallWindow`.
- `guardianCancelAll(sig, otherHalves, nextPkHash)`: see below.
- `unfreeze()`: owner only.
- `deposit(amount)`: pulls tUSD8 from the sender.

**Storage**

- `owner`, `token`, `registry`
- `nonce` (owner messages), `guardianNonce`
- `instantCap`, `recallWindow`, `guardianPkHash`, `frozen`
- monthly instant spend counter
- `pending[id]`: `{to, amount, releaseAt, status}` and a list of open ids (`pendingIds()`)
- one pending settings change with its `eta`

There is no separate escrow contract. Held money stays in the vault until `release`, so a cancel is just a state change.

### HoldfastFactory

Deploys a vault per user and records which addresses are real vaults. The registry trusts vaults the factory made, and the relayer uses the same record to refuse calls to anything else.

### LamportLib

Pure library that rebuilds a Lamport public key hash from a signature. Has its own tests.

### MockTUSD8

ERC-20 with a public `mint`, used in tests and as a fallback if real tUSD8 can't be obtained on testnet. Decimals follow `docs/aevum.md` (6 by default).

## EIP-712 messages

Domain: `name`, `version` as set in `HoldfastVault` (TODO: copy the final strings here), `chainId`, and `verifyingContract` = the vault address. A signature for one vault can't be replayed on another vault or another chain.

```
Pay(address to, uint256 amount, uint256 nonce, uint256 deadline)
Recall(uint256 id, uint256 nonce)
Settings(...)   // TODO: fields as implemented (instantCap, recallWindow, guardianPkHash, nonce)
```

`nonce` is the vault's owner nonce and goes up by one per accepted message. `deadline` stops an old signed payment from being submitted much later.

## The guardian's Lamport key

### Why not just another ECDSA key

ECDSA security rests on the discrete log problem. Shor's algorithm solves it in polynomial time on a large enough quantum computer, so whoever sees an ECDSA public key (which every signed transaction reveals) can recover the private key. If the guardian used ECDSA, a quantum attacker could take both the owner key and the guardian key at the same time and the guardian would be useless.

A Lamport signature only relies on the hash function being hard to invert. The best known quantum attack on that is Grover's search, which turns a 256-bit preimage search into roughly 2^128 work. That is still out of reach. This is the same reason the NIST hash-based standards (SPHINCS+/SLH-DSA, XMSS, LMS) are considered quantum-safe.

### Key layout: 512 leaves

- Secret key: 256 pairs of random 32-byte values, `sk[i][0]` and `sk[i][1]` for `i = 0..255`. 512 secrets in total.
- Public key: `pk[i][b] = keccak256(sk[i][b])`. 512 leaf hashes.
- On chain we store only `guardianPkHash = keccak256(pk[0][0] ‖ pk[0][1] ‖ pk[1][0] ‖ ... ‖ pk[255][1])`, one 32-byte word.

The app generates keys in the browser and keeps them in `localStorage` on the guardian's phone.

### Signing a cancel

The message is

```
m = keccak256(abi.encode(vault, guardianNonce, "CANCEL_ALL", nextPkHash))
```

Bit `i` of `m` is read most-significant first. For each bit, the guardian reveals one secret, `sig[i] = sk[i][bit_i]`, and sends the hash of the other one, `otherHalves[i] = pk[i][1 - bit_i]`.

### Verifying

For each `i`, the contract hashes `sig[i]`, puts it in slot `bit_i` of pair `i`, and puts `otherHalves[i]` in the other slot. It hashes the 512 rebuilt leaves in order and compares the result with `guardianPkHash`. A zero `guardianPkHash` (no guardian set) always fails.

Calldata is 512 × 32 bytes = 16 KB plus `nextPkHash`. Verification is 257 keccak calls.

### One-time keys and nextPkHash chaining

A Lamport key must sign only once. A signature reveals one secret of every pair; a second signature on a different message reveals the other secret for about half the pairs, and an attacker can then mix and match to sign messages of their own.

So each cancel rotates the key in the same transaction:

1. Before signing, the guardian's app generates the next key pair and computes its `nextPkHash`.
2. `nextPkHash` is part of `m`, so it is covered by the signature and nobody watching the mempool can swap it.
3. On success, the vault sets `guardianPkHash = nextPkHash` and increments `guardianNonce`.

The nonce and the vault address in `m` stop a captured signature from being replayed later or against a different vault. Replaying a pending signature as-is does nothing an attacker would want: it cancels and freezes, which is what the guardian asked for.

### What the guardian can and can't do

- Can: cancel every pending payment, cancel the pending settings change, set `frozen = true`. One transaction, however many payments are held.
- Can't: move funds, change `instantCap` or `recallWindow`, change its own key except by the chained rotation above, or unfreeze.

`unfreeze()` belongs to the owner.

## Relayer

`relayer/server.js` is about 50 lines of Node and viem. It takes `POST /execute` with `{to, data}` and sends the transaction from its own key, so the user never holds the native gas token.

It only forwards a call if:

1. the 4-byte selector is one of the vault's write functions (`execute`, `recall`, `release`, `guardianCancelAll`, `unfreeze`, and the settings setter), read from the vault ABI at startup; and
2. `to` is a vault, checked with the factory's `isVault(address)` if it has one, otherwise against `ALLOWED_VAULTS` in `.env`.

Signatures are checked by the vault, not the relayer. A call with a bad signature fails gas estimation, so the relayer never sends it and pays nothing. `GET /health` returns the relayer address, chain ID and the allowed selectors. CORS is open because the app is a static site.

## Sequences

### Instant payment to a bonded payee

```mermaid
sequenceDiagram
    actor O as Owner phone
    participant R as Relayer
    participant V as HoldfastVault
    participant G as PayeeBondRegistry
    participant T as tUSD8
    O->>O: sign Pay(to=Kestrel Pharmacy, 18, nonce, deadline)
    O->>R: POST /execute {vault, calldata}
    R->>R: selector allowed? vault known?
    R->>V: execute(Pay, sig)
    V->>V: check signature, nonce, deadline, not frozen
    V->>G: isInstantEligible(payee, 18)
    G-->>V: true (bond capacity left)
    V->>V: monthly instant spend + 18 <= instantCap
    V->>T: transfer(payee, 18)
    V->>G: recordInstant(payee, 18)
    V-->>R: event PaidInstant
    R-->>O: tx hash + explorer link
```

### Held payment, then recall

```mermaid
sequenceDiagram
    actor O as Owner phone
    participant R as Relayer
    participant V as HoldfastVault
    participant G as PayeeBondRegistry
    O->>R: signed Pay(to=unknown address, 400)
    R->>V: execute(Pay, sig)
    V->>G: isInstantEligible(to, 400)
    G-->>V: false (not registered)
    V->>V: pending[id] = {to, 400, releaseAt = now + recallWindow}
    V-->>O: event Held(id, to, 400, releaseAt)
    Note over O: "This payee isn't verified.<br/>You can undo until 14:32."
    alt owner taps Undo before releaseAt
        O->>R: signed Recall(id, nonce)
        R->>V: recall(id, sig)
        V-->>O: event Recalled(id), money stays in vault
    else nobody acts
        Note over V: after releaseAt, anyone may call release(id)
        V->>V: release(id): transfer to payee, event Released
    end
```

### Guardian cancel-all

```mermaid
sequenceDiagram
    actor A as Attacker with owner key
    actor Gd as Guardian phone
    participant R as Relayer
    participant V as HoldfastVault
    loop 20 times
        A->>R: signed Pay(to=attacker, amount)
        R->>V: execute(...)
        V-->>A: event Held(id, ...)
    end
    Gd->>V: read pendingIds(), guardianNonce
    Gd->>Gd: generate next Lamport key, compute nextPkHash
    Gd->>Gd: m = keccak(vault, guardianNonce, "CANCEL_ALL", nextPkHash)
    Gd->>Gd: sign m: reveal 256 secrets, attach 256 other halves
    Gd->>R: POST /execute guardianCancelAll(sig, otherHalves, nextPkHash)
    R->>V: guardianCancelAll(...)
    V->>V: rebuild 512 leaves, hash, compare with guardianPkHash
    V->>V: cancel all pending payments and pending settings
    V->>V: frozen = true, guardianPkHash = nextPkHash, guardianNonce++
    V-->>Gd: event GuardianCancelAll(20)
    A->>R: signed Pay(...)
    R--xA: rejected (vault reverts Frozen)
```
