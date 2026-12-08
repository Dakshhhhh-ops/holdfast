// self-check: signature from src/lamport.js verifies under LamportLib.sol's rule (MSB-first)
import assert from 'node:assert'
import { keccak256, concat, hexToBigInt, toHex } from 'viem'
import { genKeypair, sign } from './src/lamport.js'
const kp = genKeypair(keccak256(toHex('seed'))), m = keccak256(toHex('msg'))
const { sig, otherHalves } = sign(kp.sk, m), bits = hexToBigInt(m), leaves = []
for (let i = 0; i < 256; i++) {
  const rev = keccak256(sig[i])
  leaves.push(...(((bits >> BigInt(255 - i)) & 1n) ? [otherHalves[i], rev] : [rev, otherHalves[i]]))
}
assert.equal(keccak256(concat(leaves)), kp.pkHash)
console.log('lamport ok')
