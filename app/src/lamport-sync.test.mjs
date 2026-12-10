import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keccak256 } from 'viem'
import { genKeypair, seedFor, seedAfter, catchUp } from './lamport.js'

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

test('seedAfter is key #n of the chain', () => {
  assert.equal(seedAfter(s0, 0), s0)
  assert.equal(seedAfter(s0, 7n), nth(7))
})

test('catchUp jumps straight to key #guardianNonce, past the walk limit', () => {
  const far = nth(200)
  assert.equal(seedFor(s0, genKeypair(far).pkHash), null) // the walk alone gives up at 64
  assert.equal(catchUp(s0, genKeypair(far).pkHash, s0, 200n), far)
})

test('catchUp falls back to the walk when the guess misses', () => {
  // guardian was set to key #3 later (nonce 0 then), so key #nonce is wrong; the walk still finds it
  assert.equal(catchUp(s0, genKeypair(nth(3)).pkHash, s0, 0n), nth(3))
  assert.equal(catchUp(s0, genKeypair('0x' + '22'.repeat(32)).pkHash, s0, 5n), null)
})
