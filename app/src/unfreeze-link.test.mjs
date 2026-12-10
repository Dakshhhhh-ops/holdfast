import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unfreezeLink, readUnfreeze } from './unfreeze-link.js'

const a = { nonce: 1765400000000123456n, deadline: 1765486400n, sig: '0x' + 'ab'.repeat(65) }

test('an unfreeze link reads back to the same approval', () => {
  const link = unfreezeLink('https://example.org/holdfast/', a)
  assert.ok(link.startsWith('https://example.org/holdfast/#guardian?unfreeze='))
  assert.deepEqual(readUnfreeze(new URL(link).hash), a)
})

test('a missing or damaged approval reads as null', () => {
  assert.equal(readUnfreeze('#guardian'), null)
  assert.equal(readUnfreeze(''), null)
  assert.equal(readUnfreeze(`#guardian?unfreeze=${a.nonce}.${a.deadline}.${a.sig.slice(0, -2)}`), null) // cut short
  assert.equal(readUnfreeze(`#guardian?unfreeze=-1.${a.deadline}.${a.sig}`), null)
  assert.equal(readUnfreeze(`#guardian?unfreeze=${a.nonce}.${a.deadline}.${a.sig}x`), null)
})
