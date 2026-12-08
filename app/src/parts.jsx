import { useEffect, useState } from 'react'
import { ready, nameOf, short, fmt, clock, left, useNow, invoiceOf } from './lib'

export function NotConnected() {
  if (ready) return null
  return <p className="notice">Not connected to the network yet. Add the addresses to <code>deployments.json</code>.</p>
}

// Held payments with a live countdown; `action` renders the per-row button (Owner: Undo).
export function HeldList({ items, action, empty = 'Nothing is waiting.' }) {
  const now = useNow()
  if (!items) return null
  if (!items.length) return <p className="muted">{empty}</p>
  return (
    <ul className="held">
      {items.map(p => (
        <li key={String(p.id)} className="row">
          <div>
            <strong>{fmt(p.amount)}</strong> to {nameOf(p.to) || <span className="mono">{short(p.to)}</span>}
            <div className="muted">
              {p.needsApproval ? 'From your assistant · waits for the owner\'s OK' : p.releaseAt * 1000 > now ? <>Goes out at {clock(p.releaseAt)} · {left(p.releaseAt, now)} left</> : 'Undo time has ended'}
            </div>
          </div>
          {action?.(p)}
        </li>
      ))}
    </ul>
  )
}

// What the assistant read before an agent payment, checked against the fingerprint (invoiceHash) the vault logged.
export function InvoiceSource({ id, hash }) {
  const [inv, setInv] = useState(null)
  useEffect(() => { let on = true; invoiceOf({ id, hash }).then(v => on && setInv(v), () => {}); return () => { on = false } }, [id, hash])
  if (!inv) return null
  return <div className="invoice">
    <p className="muted">What your assistant read:</p>
    {inv.text != null ? <pre>{inv.text}</pre> : <p className="muted">(The text is on the assistant's computer, not this phone.)</p>}
    <p className={`hint ${inv.text == null ? '' : inv.ok ? 'ok' : 'bad'}`}>
      {inv.text == null ? 'This text is fingerprinted on-chain' : inv.ok ? 'This text is fingerprinted on-chain ✓ It is exactly what the assistant read.' : "This text does NOT match the on-chain fingerprint."}
      {' '}<span className="mono">{short(inv.hash)}</span>
    </p>
  </div>
}

export function Status({ msg }) {
  return <p className={`status ${msg?.tone || ''}`} role="status" aria-live="polite">{msg?.text || ''}</p>
}
