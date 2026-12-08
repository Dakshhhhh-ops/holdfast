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
