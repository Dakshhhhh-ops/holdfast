// Checks app/src/lamport.js against the vector written by `forge test` (LamportLibTest.test_WriteVector).
// Run: node contracts/test/lamport-vector.mjs   (viem resolves from app/node_modules)
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { genKeypair, sign, guardianMessage } from '../../app/src/lamport.js'

const { keccak256, concat, toHex } = createRequire(new URL('../../app/package.json', import.meta.url))('viem')

const v = JSON.parse(readFileSync(new URL('./vectors.json', import.meta.url)))
const kp = genKeypair(v.seed)
assert.equal(kp.pkHash, v.pkHash, 'pkHash')
assert.equal(genKeypair(keccak256(toHex('next'))).pkHash, v.nextPkHash, 'nextPkHash')
const m = guardianMessage(v.chainId, v.vault, v.guardianNonce, 'CANCEL_ALL', v.nextPkHash)
assert.equal(m, v.message, 'message')
const { sig, otherHalves } = sign(kp.sk, m)
assert.equal(keccak256(concat(sig)), v.sigHash, 'sig')
assert.equal(keccak256(concat(otherHalves)), v.otherHash, 'otherHalves')
console.log('lamport vector ok')
