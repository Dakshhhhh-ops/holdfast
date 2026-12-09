import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hashStruct, keccak256, toBytes, encodeAbiParameters, concat, pad } from 'viem'
import { types, billKey, checkBill, lastPaid } from './lib.mjs'

const sol = readFileSync(new URL('../contracts/src/HoldfastVault.sol', import.meta.url), 'utf8')
const typeString = name => `${name}(${types[name].map(f => `${f.type} ${f.name}`).join(',')})`

test('agent EIP-712 types match the vault contract', () => {
  for (const name of ['SessionPay', 'GrantSession']) assert.ok(sol.includes(`"${typeString(name)}"`), typeString(name))
})

// The vault hashes the payee list as keccak256(abi.encodePacked(payees)); EIP-712 hashes address[] the same way.
test('GrantSession payee list hashes like the contract', () => {
  const g = { key: '0x' + '11'.repeat(20), budget: 10n, expiry: 20n, payees: ['0x' + '22'.repeat(20), '0x' + '33'.repeat(20)], nonce: 1n, deadline: 2n }
  const solidity = keccak256(encodeAbiParameters(
    ['bytes32', 'address', 'uint256', 'uint256', 'bytes32', 'uint256', 'uint256'].map(type => ({ type })),
    [keccak256(toBytes(typeString('GrantSession'))), g.key, g.budget, g.expiry, keccak256(concat(g.payees.map(a => pad(a)))), g.nonce, g.deadline]))
  assert.equal(hashStruct({ data: g, primaryType: 'GrantSession', types }), solidity)
})

test('billKey: a resend with the same payee, reference and amount matches', () => {
  const a = { payeeName: 'Kestrel Pharmacy', invoiceRef: 'RX-2026-12-0381', amount: '0.18' }
  assert.equal(billKey({ payeeName: 'kestrel  pharmacy', invoiceRef: ' rx 2026/12/0381 ', amount: '0.180' }), billKey(a))
  assert.notEqual(billKey({ ...a, amount: '0.19' }), billKey(a))
  assert.notEqual(billKey({ ...a, payeeName: 'Kestrel Haulage' }), billKey(a))
  assert.notEqual(billKey({ ...a, invoiceRef: 'RX-2026-12-0382' }), billKey(a))
  assert.equal(billKey({ ...a, invoiceRef: '' }), null) // no reference: can't dedupe
  assert.equal(billKey({ ...a, invoiceRef: ' - ' }), null)
  assert.equal(billKey({ ...a, amount: '1.00' }), billKey({ ...a, amount: '1' }))
  assert.notEqual(billKey({ ...a, amount: '10' }), billKey({ ...a, amount: '1' }))
})

test('checkBill: a listed, bonded, registered, usual, new bill passes every check', () => {
  const reg = '0x' + '22'.repeat(20)
  const x = { payeeName: 'Kestrel Pharmacy', address: null, amount: '0.20', invoiceRef: 'RX-2' }
  const bills = {
    [billKey({ ...x, invoiceRef: 'RX-0', amount: '5' })]: { invoice: 'a.txt', outcome: 'paid instantly', ts: '2026-11-01' },
    [billKey({ ...x, invoiceRef: 'RX-1', amount: '0.18' })]: { invoice: 'b.txt', outcome: 'paid instantly', ts: '2026-12-01' },
    [billKey({ ...x, invoiceRef: 'RX-9', amount: '0.01' })]: { invoice: 'c.txt', outcome: 'held for owner approval (id 3)', ts: '2026-12-05' },
  }
  const last = lastPaid(bills, 'kestrel pharmacy')
  assert.equal(last.invoice, 'b.txt') // latest paid one; held bills don't count
  assert.equal(last.amount, '0.18')
  const checks = checkBill({ x, registered: reg, listed: true, eligible: true, last, seen: undefined, key: billKey(x) })
  assert.deepEqual(checks.map(c => c.name), ['listed', 'bonded', 'address', 'amount', 'resend'])
  assert.ok(checks.every(c => c.ok === true && c.note), JSON.stringify(checks))
})

test('checkBill: a changed address, big jump and resend each fail with a reason', () => {
  const reg = '0x' + '22'.repeat(20), evil = '0x' + '66'.repeat(20)
  const x = { payeeName: 'Kestrel Pharmacy', address: evil, amount: '9', invoiceRef: 'RX-1' }
  const ok = Object.fromEntries(checkBill({ x, registered: reg, listed: false, eligible: false, last: { invoice: 'b.txt', amount: '0.18' }, seen: { invoice: 'b.txt', outcome: 'paid instantly' }, key: billKey(x) }).map(c => [c.name, c]))
  for (const n of ['listed', 'bonded', 'address', 'amount', 'resend']) assert.equal(ok[n].ok, false, n)
  assert.match(ok.address.note, /differs from the registered/)
})

test('checkBill: unknown facts are null, not passed', () => {
  const x = { payeeName: 'Nobody', address: null, amount: '1', invoiceRef: '' }
  const dry = checkBill({ x, last: null, key: null }) // dry run: no chain reads
  assert.ok(dry.every(c => c.ok === null), JSON.stringify(dry))
  const unreg = Object.fromEntries(checkBill({ x, registered: null, last: null, key: null }).map(c => [c.name, c.ok]))
  assert.deepEqual(unreg, { listed: null, bonded: null, address: false, amount: null, resend: null })
  assert.equal(lastPaid({}, 'Nobody'), null)
})
