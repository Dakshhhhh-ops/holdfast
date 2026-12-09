// Alert wording and batching, no network. Run: npm test
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { plan, message } from './format.mjs'

const NOW = Date.UTC(2026, 11, 9, 14, 27) // 14:27 UTC on 9 Dec
const at = (h, m) => BigInt(Date.UTC(2026, 11, 9, h, m) / 1000)
const THIEF = '0xabc0000000000000000000000000000000001234', PHARMACY = '0x1110000000000000000000000000000000005678'
const names = { [PHARMACY]: 'Kestrel Pharmacy' }
const ctx = { payeeOf: async a => ({ name: names[a] ?? '' }), appUrl: 'https://app.test/', explorer: 'https://x.test', now: NOW }
let n = 0
const log = (eventName, args) => ({ eventName, args, transactionHash: `0xt${++n}`, blockNumber: 7n, logIndex: n })
const held = (to, amount, releaseAt) => log('Held', { id: BigInt(n), to, amount, releaseAt })
const noLeak = t => assert.doesNotMatch(t, /\u2014|undefined|NaN|\[object/, t)

test('one held payment: who, how much, when it leaves, why, and the guardian link', async () => {
  const t = await message([held(THIEF, 1_250_000n, at(14, 32))], ctx)
  noLeak(t)
  const [first, ...rest] = t.split('\n')
  assert.equal(first, 'Holdfast: 1.25 tUSD8 to unverified 0xabc0…1234 leaves at 14:32 UTC on 9 Dec (5 minutes left)')
  assert.ok(rest.includes(`To: ${THIEF}, NOT on the trusted payee list`), t)
  assert.ok(rest.includes('Why held: the account is not on the trusted payee list.'), t)
  assert.ok(rest.includes('Not expected? Cancel on the Guardian screen: https://app.test/#guardian'), t)
  assert.ok(rest.includes(`Details: https://x.test/tx/0xt${n}`), t)
})

test('trusted payee over its bond says so', async () => {
  const t = await message([held(PHARMACY, 1_100_000n, at(16, 27))], ctx)
  assert.match(t, /^Holdfast: 1\.1 tUSD8 to Kestrel Pharmacy leaves at 16:27 UTC on 9 Dec \(2 hours left\)/)
  assert.ok(t.includes(`Kestrel Pharmacy (${PHARMACY})`) && t.includes("more than the payee's bond"), t)
})

test('a Q-Day drain of 20 holds is one message with count, total and the first release', async () => {
  const logs = [log('SessionGranted', { key: THIEF, budget: 5_000_000n, expiry: at(20, 0) })]
  for (let i = 0; i < 20; i++) logs.push(held(THIEF, 50_000_000n, at(14, 32 + (i % 3))))
  logs.push(log('SettingsQueued', { instantCap: 9_000_000n, recallWindow: 60n, guardianPkHash: '0x00', recoveryAddress: THIEF, eta: at(15, 0) }))
  const groups = plan(logs)
  assert.deepEqual(groups.map(g => [g[0].eventName, g.length]), [['SessionGranted', 1], ['Held', 20], ['SettingsQueued', 1]])
  const t = await message(groups[1], ctx)
  noLeak(t)
  assert.equal(t.split('\n')[0], 'Holdfast: 20 payments to unverified 0xabc0…1234 waiting, 1,000 tUSD8 total, first leaves at 14:32 UTC on 9 Dec (5 minutes left)')
  assert.match(t, /They are sent automatically/)
})

test('holds to several payees list each one and every reason', async () => {
  const t = await message([held(THIEF, 2_000_000n, at(14, 40)), held(PHARMACY, 3_000_000n, at(14, 35))], ctx)
  assert.match(t, /^Holdfast: 2 payments to 2 accounts waiting, 5 tUSD8 total, first leaves at 14:35 UTC/)
  assert.ok(t.includes(`- ${THIEF}, NOT on the trusted payee list`) && t.includes(`- Kestrel Pharmacy (${PHARMACY})`), t)
  assert.ok(t.includes('Why held: the account is not') && t.includes("Why held: the amount is more"), t)
})

test('assistant, session, settings, recovery and cancel-all each say what happened and why', async () => {
  const cases = [
    [log('AgentHeld', { id: 1n, key: THIEF, to: PHARMACY, amount: 4_000_000n, invoiceHash: '0x00' }), /^Holdfast: the bill-pay assistant wants to pay 4 tUSD8 to Kestrel Pharmacy, waiting for approval\n[\s\S]*Why held: assistant payments/],
    [log('SessionGranted', { key: THIEF, budget: 5_000_000n, expiry: at(20, 27) }), /^Holdfast: a new bill-pay assistant session may spend up to 5 tUSD8, until 20:27 UTC on 9 Dec \(6 hours left\)\n[\s\S]*owner key may be stolen/],
    [log('SettingsQueued', { instantCap: 9_000_000n, recallWindow: 60n, guardianPkHash: '0x00', recoveryAddress: THIEF, eta: at(15, 27) }), /^Holdfast: the safety settings change at 15:27 UTC on 9 Dec \(1 hour left\)\n[\s\S]*hold other payments for 1 minute[\s\S]*Why held/],
    [log('RecoveryQueued', { newOwner: THIEF, eta: at(14, 20) }), /^Holdfast: the account moves to a new owner at 14:20 UTC on 9 Dec \(7 minutes ago\)/],
    [log('GuardianCancelAll', { cancelEpoch: 1n }), /^Holdfast: the guardian cancelled all held payments and locked the account\n/],
  ]
  for (const [l, re] of cases) { const t = await message([l], ctx); noLeak(t); assert.match(t, re) }
})

test('no APP_URL: no guardian link', async () => {
  const t = await message([held(THIEF, 1n, at(14, 32))], { ...ctx, appUrl: '' })
  assert.doesNotMatch(t, /#guardian|Guardian screen/)
})
