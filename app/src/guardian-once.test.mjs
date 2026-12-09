import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keccak256, toHex } from 'viem'
import { genKeypair } from './lamport.js'
import { signOnce } from './guardian-once.js'

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) } }

test('one guardian key never signs two different messages', () => {
  const store = memory(), kp = genKeypair(keccak256(toHex('guardian seed')))
  const slot = `vaultA:guardianSigned:${kp.pkHash}`
  const m1 = keccak256(toHex('CANCEL_ALL nonce 3')), m2 = keccak256(toHex('UNFREEZE nonce 3'))
  const first = signOnce(store, slot, kp.sk, m1, 'CANCEL_ALL')
  assert.deepEqual(signOnce(store, slot, kp.sk, m1, 'CANCEL_ALL'), first, 'a retry of the same message must still work')
  assert.throws(() => signOnce(store, slot, kp.sk, m2, 'UNFREEZE'), /already signed a different action \("Cancel all & freeze"\)/)
  assert.equal(JSON.parse(store.getItem(slot)).message, m1, 'the refused message is not recorded')
  // the next key in the chain, or the same key on another vault, has its own slot
  const next = genKeypair(keccak256(keccak256(toHex('guardian seed'))))
  assert.doesNotThrow(() => signOnce(store, `vaultA:guardianSigned:${next.pkHash}`, next.sk, m2, 'UNFREEZE'))
  assert.doesNotThrow(() => signOnce(store, `vaultB:guardianSigned:${kp.pkHash}`, kp.sk, m2, 'UNFREEZE'))
})
