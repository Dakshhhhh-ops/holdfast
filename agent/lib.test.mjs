import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { hashStruct, keccak256, toBytes, encodeAbiParameters, concat, pad } from 'viem'
import { types } from './lib.mjs'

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
