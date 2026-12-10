import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { story, chunks, FALLBACK, TEST_VAULT } from './live-proof.js'

const V = '0xF8597B6B1Fdf197678E8104f18079EAB12eB55ED'
const PHARMACY = '0x56e9cc0A43367459C4117338d25a59b8f2cDC55D'
const payees = [{ name: 'Kestrel Pharmacy', address: PHARMACY }]
let n = 0
const log = (address, eventName, args, blockNumber) => ({ address, eventName, args, blockNumber, logIndex: 0, transactionHash: `0x${(++n).toString(16).padStart(64, '0')}` })

// The demo and test vaults' real history on Aevum (block numbers and amounts as read from the chain).
const real = [
  log(V, 'Deposited', { from: '0x2BE9', amount: 2500000n }, 5349281n),
  log(V, 'Recalled', { id: 1n }, 5349641n), // out of order on purpose
  log(V, 'Held', { id: 1n, to: '0x4E50cf44694E7ae3687C19BcfEDc9010F2906a47', amount: 10000n }, 5349636n),
  log(V, 'AgentPaid', { to: PHARMACY, amount: 180000n }, 5349819n),
  log(V, 'AgentHeld', { id: 2n, to: '0x9F3cfB864b38dD2eC8d318c5A4f6faF8C7Fd0B4E', amount: 300000n }, 5349930n),
  log(TEST_VAULT, 'Held', { id: 1n, to: '0x5FbA8AC993C61Ce6372d214C3bD813eaE957Bc42', amount: 10000n }, 5349615n),
  log(TEST_VAULT, 'GuardianCancelAll', { cancelEpoch: 1n }, 5349628n),
  log(V, 'EIP712DomainChanged', {}, 5349000n),
]

test('real history reads as plain sentences, oldest first', () => {
  const { entries } = story(real, payees)
  assert.deepEqual(entries.map(e => e.what), [
    'Money was added to the vault.',
    'A payment to an unknown address waited, then the guardian cancelled it.',
    'The guardian cancelled everything waiting with one signature and froze the vault.',
    'A payment to an unknown address waited, then the owner took it back.',
    'The owner took the held payment back. The money stayed in the vault.',
    'The bill-pay assistant paid a real bill from Kestrel Pharmacy.',
    'The bill-pay assistant tried to pay an unknown address. It is held until the owner says yes.',
  ])
  assert.equal(entries[4].amount, 10000n) // the recall shows the amount it kept
  assert.deepEqual(entries.map(e => e.test), [false, true, true, false, false, false, false])
})

test('totals: what was held, and 0 reached unknown addresses', () => {
  const { heldTotal, unknownTotal } = story(real, payees)
  assert.equal(heldTotal, 320000n)
  assert.equal(unknownTotal, 0n)
})

test('money released to an unknown address is counted, not hidden', () => {
  const { entries, unknownTotal } = story([
    log(V, 'Held', { id: 9n, to: '0xBAD0', amount: 5n }, 1n),
    log(V, 'Released', { id: 9n, to: '0xBAD0', amount: 5n }, 2n),
  ], payees)
  assert.equal(unknownTotal, 5n)
  assert.match(entries[0].what, /waited out the undo time, then went out/)
})

test('a cancel-all only cancels the held payments of its own vault', () => {
  const { entries } = story([
    log(V, 'Held', { id: 1n, to: PHARMACY, amount: 1n }, 1n),
    log(TEST_VAULT, 'GuardianCancelAll', { cancelEpoch: 1n }, 2n),
  ], payees)
  assert.equal(entries[0].what, 'A payment to Kestrel Pharmacy is waiting. The owner can still take it back.')
})

test('chunks stay within the 1000-block limit and cover the range', () => {
  const c = chunks(100n, 2600n)
  assert.deepEqual(c, [[100n, 1099n], [1100n, 2099n], [2100n, 2600n]])
  const far = chunks(0n, 1_000_000n)
  assert.ok(far.every(([a, b]) => b - a < 1000n && b >= a))
  assert.equal(far.at(-1)[1], 1_000_000n)
  assert.equal(far.length, 22) // 20000 after the deploy + the latest 2000
})

test('fallback list is the proof txs from README.md', () => {
  const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8')
  for (const e of FALLBACK) {
    assert.match(e.hash, /^0x[0-9a-f]{64}$/)
    assert.ok(readme.includes(e.hash), e.hash)
  }
})
