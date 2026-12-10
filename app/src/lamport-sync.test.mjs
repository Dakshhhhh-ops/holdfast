import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keccak256 } from 'viem'
import { genKeypair, seedFor } from './lamport.js'

const s0 = '0x' + '11'.repeat(32)
const nth = n => { let s = s0; for (let i = 0; i < n; i++) s = keccak256(s); return s }

test('seedFor finds a later key in the same chain', () => {
  assert.equal(seedFor(s0, genKeypair(s0).pkHash), s0)
  assert.equal(seedFor(s0, genKeypair(nth(3)).pkHash), nth(3))
})

test('seedFor refuses a key outside the chain or beyond max', () => {
  assert.equal(seedFor(s0, genKeypair('0x' + '22'.repeat(32)).pkHash), null)
  assert.equal(seedFor(s0, genKeypair(nth(5)).pkHash, 4), null)
})
