import { sign } from './lamport.js'

// A Lamport key is safe for one message only: signatures over two different messages reveal enough of it to forge a
// third. So the message is written down before the signature can leave this device, and the key refuses any other.
// Signing the same message again (a retry after a failed send) gives the same signature and reveals nothing new.
const DOING = { CANCEL_ALL: 'Cancel all & freeze', UNFREEZE: 'Approve unfreeze', RECOVER_OWNER: 'Help recover the account' }

export function signOnce(store, slot, sk, message, tag) {
  const before = JSON.parse(store.getItem(slot) || 'null')
  if (before && before.message !== message) {
    const what = DOING[before.tag] || 'another action'
    throw new Error(`This guardian key already signed a different action ("${what}") that did not go through. Each key may sign only one thing, so it will not sign this. Try "${what}" again, or ask the owner to set up a new guardian key.`)
  }
  if (!before) store.setItem(slot, JSON.stringify({ tag, message }))
  return sign(sk, message)
}
