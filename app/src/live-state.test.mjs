import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, reduce, rowState, money, cents } from './live-state.js'

// Shapes as drill/drill.mjs emits them.
const step = (n, outcome, extra = {}) => ({ type: 'step', step: { n, outcome, ok: true, status: 'success', txHash: '0x' + n, ...extra } })
const run = [
  { type: 'wait', seconds: 9, why: 'Safety wait.' },
  { type: 'start', balance: '$1.00' },
  step(1, 'Held: $0.10 to 0x12…34 can\'t leave before 12:00:00. Nothing moved.'),
  step(2, 'Held for owner approval: $0.05 to unverified 0x56…78 never auto-releases.'),
  step(3, 'Queued, not applied: instant cap $1000.00 and recovery to the thief would only start at 12:00:00.'),
  step(4, '2 held payment(s) + 1 settings change cancelled, vault frozen.'),
  step(5, 'Refused on chain: still frozen.', { status: 'reverted' }),
  step(6, 'Unfrozen with the owner\'s signature and guardian key #3. Balance untouched: $1.00.'),
  step(6, 'Fresh agent session granted; it starts 12:01:00 (one recall window from now).'),
]

test('wait sets a countdown, start clears it', () => {
  const w = reduce(initial, run[0], 1000)
  assert.equal(w.phase, 'waiting'); assert.equal(w.until, 10000)
  const s = reduce(w, run[1])
  assert.equal(s.phase, 'running'); assert.equal(s.until, 0); assert.equal(s.start, '$1.00')
})

test('money comes only from step data', () => {
  let st = initial
  assert.deepEqual(money(st), { tried: null, left: null, start: null, after: null })
  st = run.slice(0, 3).reduce((a, e) => reduce(a, e), st)
  assert.equal(money(st).tried, 10); assert.equal(money(st).left, null) // not known until the reset reads the balance
  st = run.slice(3).reduce((a, e) => reduce(a, e), st)
  assert.deepEqual(money(st), { tried: 15, left: 0, start: 100, after: 100 })
})

test('a drained vault shows what left', () => {
  const st = [{ type: 'start', balance: '$1.00' }, step(6, 'Balance untouched: $0.90.')].reduce((a, e) => reduce(a, e), initial)
  assert.equal(money(st).left, 10)
})

test('a failed hold does not count as tried', () => {
  const st = reduce(initial, step(1, 'Not held (paid instantly?)', { ok: false }))
  assert.equal(money(st).tried, null)
})

test('done replaces steps with the run; error keeps what came', () => {
  const st = run.reduce((a, e) => reduce(a, e), initial)
  assert.equal(reduce(st, { type: 'done', run: { steps: st.steps.slice(0, 2) } }).steps.length, 2)
  const e = reduce(st, { type: 'error', error: 'boom' })
  assert.equal(e.phase, 'error'); assert.equal(e.steps.length, st.steps.length); assert.match(e.note, /boom/)
})

test('row states', () => {
  assert.deepEqual(rowState(1, [], true, 1), ['sending', 'Sending…'])
  assert.deepEqual(rowState(2, [], true, 1), ['pending', 'Pending'])
  assert.deepEqual(rowState(5, [{ ok: true, status: 'reverted' }], false, 6), ['reverted', 'Reverted, as expected'])
  assert.deepEqual(rowState(6, [{ ok: true }, { ok: false }], false, 7), ['failed', 'Failed'])
})

test('cents', () => {
  assert.equal(cents('$0.07'), 7); assert.equal(cents('$12'), 1200); assert.equal(cents('no money'), null)
})
