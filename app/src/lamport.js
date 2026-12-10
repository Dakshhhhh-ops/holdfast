// Lamport one-time signatures, matching contracts/src/LamportLib.sol.
// sk[i][b] = keccak256(abi.encode(bytes32 seed, uint256 i, uint256 b)), pk[i][b] = keccak256(sk[i][b]),
// pkHash = keccak256(pk[0][0] || pk[0][1] || ... || pk[255][1]). Bit i of the message is MSB-first.
// A key signs ONE message; the contract rotates to nextPkHash on every use.
import { keccak256, concat, hexToBigInt, encodeAbiParameters } from 'viem'

export function genKeypair(seed) {
  const sk = [], pk = []
  for (let i = 0; i < 256; i++) {
    const pair = [0n, 1n].map(b =>
      keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }, { type: 'uint256' }], [seed, BigInt(i), b])))
    sk.push(pair)
    pk.push(pair.map(s => keccak256(s)))
  }
  return { sk, pk, pkHash: keccak256(concat(pk.flat())) }
}

export function sign(sk, messageHash) {
  const m = hexToBigInt(messageHash), sig = [], otherHalves = []
  for (let i = 0; i < 256; i++) {
    const bit = Number((m >> BigInt(255 - i)) & 1n)
    sig.push(sk[i][bit])
    otherHalves.push(keccak256(sk[i][1 - bit]))
  }
  return { sig, otherHalves }
}

// Same as HoldfastVault.guardianMessage(tag, nextPkHash); tag is 'CANCEL_ALL' or 'UNFREEZE'.
export function guardianMessage(chainId, vault, guardianNonce, tag, nextPkHash) {
  return keccak256(encodeAbiParameters(
    [{ type: 'uint256' }, { type: 'address' }, { type: 'uint256' }, { type: 'string' }, { type: 'bytes32' }],
    [BigInt(chainId), vault, BigInt(guardianNonce), tag, nextPkHash]))
}

// The seed in this chain (seed, keccak(seed), ...) whose key hashes to pkHash, within max steps; null if none.
// Lets a browser that fell behind (a shared demo seed, or a send that landed after it gave up) catch up to the
// key the vault trusts. It only ever reaches keys this seed derives, so it can't adopt a stranger's key.
export function seedFor(seed, pkHash, max = 64) {
  const want = pkHash.toLowerCase()
  for (let i = 0; i <= max; i++, seed = keccak256(seed)) if (genKeypair(seed).pkHash.toLowerCase() === want) return seed
  return null
}

// Key #n of a chain: the seed after n rotations. Each guardian action (cancel-all, unfreeze, recovery) rotates exactly
// once and bumps guardianNonce, so a vault whose guardian was set to key #0 of `base` trusts key #guardianNonce.
export function seedAfter(seed, n) {
  for (let i = 0n; i < BigInt(n); i++) seed = keccak256(seed)
  return seed
}

// The seed the vault trusts: first the cheap guess (key #guardianNonce of `base`), then the bounded walk from `seed`.
export function catchUp(seed, pkHash, base, guardianNonce) {
  const guess = base && guardianNonce != null ? seedAfter(base, guardianNonce) : null
  return guess && genKeypair(guess).pkHash.toLowerCase() === pkHash.toLowerCase() ? guess : seedFor(seed, pkHash)
}
