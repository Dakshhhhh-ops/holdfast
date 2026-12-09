import { test } from 'node:test'
import assert from 'node:assert/strict'
import { trust } from './registry-trust.js'

const fmt = v => `$${Number(v) / 1e6}`
const base = { registered: true, bond: 1_000_000n, capacity: 400_000n, custodial: false, unbonding: false, unbondAt: 0 }

test('bonded payee with room is instant up to the room left', () => {
  const t = trust(base, fmt)
  assert.equal(t.instant, true)
  assert.match(t.head, /^Paid instantly up to \$0\.4 right now/)
  assert.equal(t.warn.length, 0)
})
test('no room, custodial, unbonding and unverified all wait', () => {
  assert.equal(trust({ ...base, capacity: 0n }, fmt).instant, false)
  assert.equal(trust({ ...base, custodial: true }, fmt).badge, 'Exchange account: always waits')
  assert.match(trust({ ...base, unbonding: true, unbondAt: 1 }, fmt).warn[0], /bond stays locked until/)
  assert.equal(trust({ registered: false }, fmt).instant, false)
})
test('pending account move is a plain warning', () => {
  assert.match(trust(base, fmt, true).warn[0], /move to a new account/)
})
