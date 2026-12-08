import test from 'node:test'
import assert from 'node:assert/strict'
import { firstJson, validate } from './extract.mjs'

test('firstJson strips <think> and takes the first object', () => {
  assert.deepEqual(firstJson('<think>{"no":1}</think> ok {"a":{"b":2}} {"c":3}'), { a: { b: 2 } })
  assert.throws(() => firstJson('<think>x</think> none'))
})

test('validate rejects bad LLM output', () => {
  const ok = { payeeName: 'Kestrel Pharmacy', address: null, amount: '0.18', invoiceRef: 'RX-1', reasoning: 'x' }
  assert.equal(validate(ok).amount, '0.18')
  assert.equal(validate({ ...ok, address: '0x9f3cfb864b38dd2ec8d318c5a4f6faf8c7fd0b4e' }).address, '0x9F3cfB864b38dD2eC8d318c5A4f6faF8C7Fd0B4E')
  for (const bad of [{ amount: '0' }, { amount: '-1' }, { amount: '1e3' }, { amount: '0.1234567' }, { payeeName: '' },
    { address: '0x9F3cfB864b38dD2eC8d318c5A4f6faF8C7Fd0B4F' }, { address: '0x9F3cFB864b38dD2eC8d318c5A4f6faF8C7Fd0B4E' }])
    assert.throws(() => validate({ ...ok, ...bad }), JSON.stringify(bad))
})
