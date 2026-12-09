import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { toFunctionSelector } from 'viem'
import { MESSAGES, errorName, explain, unsure, OTHER } from './errors.js'

const dir = new URL('./abi/', import.meta.url)
const errors = readdirSync(dir).filter(f => f.endsWith('.json'))
  .flatMap(f => { const j = JSON.parse(readFileSync(new URL(f, dir))); return (j.abi ?? j).filter(x => x.type === 'error').map(x => ({ ...x, file: f })) })
const selectors = Object.fromEntries(errors.map(x => [toFunctionSelector(x), x.name]))

test('every custom error in app/src/abi/*.json has a plain message', () => {
  assert.ok(errors.length > 0, 'no errors found in the ABIs')
  const missing = errors.filter(x => !(typeof MESSAGES[x.name] === 'string' && MESSAGES[x.name].length > 10))
  assert.deepEqual(missing.map(x => `${x.file}: ${x.name}`), [])
})

test('messages never show the raw error name', () => {
  for (const x of errors) assert.ok(!explain({ data: { errorName: x.name } }).includes(x.name), x.name)
})

test('finds the error in a viem error, a relayer string and a revert selector', () => {
  const viem = { shortMessage: 'reverted', cause: { name: 'ContractFunctionRevertedError', data: { errorName: 'TooEarly' } } }
  assert.equal(errorName(viem), 'TooEarly')
  assert.equal(errorName(new Error('execution reverted: DuplicateInvoice()')), 'DuplicateInvoice')
  assert.equal(errorName(new Error(`Execution reverted with reason: custom error ${toFunctionSelector('NameTaken()')}.`), selectors), 'NameTaken')
  assert.equal(explain(new Error('DuplicateInvoice')), MESSAGES.DuplicateInvoice)
})

test('relayer status codes and network failures read plainly', () => {
  const http = status => Object.assign(new Error(`Relayer said ${status}`), { status })
  assert.equal(explain(http(503)), OTHER.paused)
  assert.equal(explain(http(429)), OTHER.busy)
  assert.equal(explain(http(403)), OTHER.forbidden)
  assert.equal(explain(new TypeError('Failed to fetch')), OTHER.offline)
  assert.equal(explain(Object.assign(new Error('x'), { reverted: true })), OTHER.refused)
  assert.equal(explain(http(422)), OTHER.refused)
  assert.equal(explain(Object.assign(new Error('TooEarly'), { status: 422 })), MESSAGES.TooEarly)
})

test('only uncertain failures offer a retry', () => {
  assert.ok(unsure(new TypeError('Failed to fetch')))
  assert.ok(unsure(Object.assign(new Error('Relayer said 503'), { status: 503 })))
  assert.ok(!unsure(Object.assign(new Error('not a Holdfast vault'), { status: 403 })))
  assert.ok(!unsure(Object.assign(new Error('reverted: NonceUsed'), { status: 500 })), 'a named contract error is final')
})

test('every `error X(` in contracts/src/*.sol has a plain message', () => {
  const src = new URL('../../contracts/src/', import.meta.url)
  const names = readdirSync(src).filter(f => f.endsWith('.sol'))
    .flatMap(f => [...readFileSync(new URL(f, src), 'utf8').matchAll(/\berror\s+(\w+)\s*\(/g)].map(m => `${f}: ${m[1]}`))
  assert.ok(names.length > 0, 'no errors found in contracts/src')
  assert.deepEqual(names.filter(x => !MESSAGES[x.split(': ')[1]]), [])
})

test('wallet and node failures say nothing was sent and what to do', () => {
  assert.equal(explain(Object.assign(new Error('User rejected the request.'), { name: 'UserRejectedRequestError' })), OTHER.rejected)
  assert.equal(explain(Object.assign(new Error('x'), { name: 'ChainMismatchError' })), OTHER.wrongChain)
  assert.equal(explain(new Error('insufficient funds for gas * price + value')), OTHER.noGas)
  assert.equal(explain(new Error('nonce too low')), OTHER.nonce)
  assert.match(explain({ data: { errorName: 'SomethingNew' } }), /no money moved/)
  for (const t of Object.values(OTHER)) assert.ok(!/[—]/.test(t), t)
})
