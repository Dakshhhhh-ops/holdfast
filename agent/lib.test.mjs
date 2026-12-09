import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hashStruct, keccak256, toBytes, encodeAbiParameters, concat, pad } from 'viem'
import { types, billKey } from './lib.mjs'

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
