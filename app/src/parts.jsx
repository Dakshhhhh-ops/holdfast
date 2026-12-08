import { ready, nameOf, short, fmt, clock, left, useNow } from './lib'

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

export function Status({ msg }) {
  return <p className={`status ${msg?.tone || ''}`} role="status" aria-live="polite">{msg?.text || ''}</p>
}
