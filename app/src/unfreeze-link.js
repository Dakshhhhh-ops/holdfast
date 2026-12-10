// Two-device unfreeze. The owner's phone signs Unfreeze(nonce, deadline) and sends it in a link; the guardian's phone
// adds its Lamport signature and submits. The link holds one owner signature that unfreezes nothing on its own.
export const unfreezeLink = (base, { nonce, deadline, sig }) => `${base}#guardian?unfreeze=${nonce}.${deadline}.${sig}`

// { nonce, deadline, sig } from a location hash, or null if it carries no well-formed approval.
export function readUnfreeze(hash) {
  const v = new URLSearchParams((hash || '').split('?')[1] || '').get('unfreeze')
  const m = /^(\d{1,78})\.(\d{1,20})\.(0x[0-9a-fA-F]{130})$/.exec(v || '')
  return m && { nonce: BigInt(m[1]), deadline: BigInt(m[2]), sig: m[3] }
}
