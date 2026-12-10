import { useEffect, useRef, useState } from 'react'
import { ready, nameOf, short, fmt, clock, left, useNow, invoiceOf, why, listen, usePoll, relayerHealth } from './lib'
import { OTHER } from './errors.js'
import './status.css'

// Copy button with a spoken result. The text it copies is on screen too, so a failed copy can be done by hand.
export function Copy({ text, what }) {
  const [said, setSaid] = useState('')
  const copy = () => Promise.resolve().then(() => navigator.clipboard.writeText(text))
    .then(() => setSaid('Copied.'), () => setSaid('Could not copy here. Select the text and copy it.'))
  return <p><button type="button" className="small" onClick={copy}>Copy {what}</button> <span className="hint" role="status">{said}</span></p>
}

export function NotConnected() {
  if (ready) return null
  return <div className="notice" role="note">
    <p><strong>Not connected to a Holdfast network yet.</strong> Nothing can be sent or shown here, and no money has moved.</p>
    <p>If someone gave you a link to try Holdfast, open that link instead. If you run this app yourself: deploy the contracts, run <code>node scripts/deployments.mjs</code> to fill <code>app/src/deployments.json</code>, then reload this page.</p>
  </div>
}

// Figures (amounts, times, addresses) in mono tabular type. Roll re-mounts each changed character, so a ticking
// countdown digits as plain tabular figures; a rolling digit looked half-drawn in still frames
export const Fig = ({ children }) => <span className="fig">{children}</span>
export const Roll = ({ text }) => <span className="fig roll">{[...text].map((c, i) => <span key={`${i}:${c}`}>{c}</span>)}</span>

// Held payments with a live countdown; `action` renders the per-row button (Owner: Undo).
export function HeldList({ items, action, empty = 'Nothing is waiting.' }) {
  const now = useNow()
  if (!items) return <p className="muted reading">Reading the vault…</p>
  if (!items.length) return <p className="muted">{empty}</p>
  return (
    <ul className="held">
      {items.map(p => (
        <li key={String(p.id)} className="row waiting">
          <div>
            <strong className="fig">{fmt(p.amount)}</strong> to {nameOf(p.to) || <span className="mono">{short(p.to)}</span>}
            <div className="muted">
              {p.needsApproval ? 'From your assistant · waits for the owner\'s OK' : p.releaseAt * 1000 > now ? <>Goes out at <Fig>{clock(p.releaseAt)}</Fig> · <Roll text={left(p.releaseAt, now)} /> left</> : 'Undo time has ended'}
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
    {/* focusable so keyboard users can scroll a long invoice */}
    {inv.text != null ? <pre tabIndex={0} role="region" aria-label="What your assistant read">{inv.text}</pre> : <p className="muted">(The text is on the assistant's computer, not this phone.)</p>}
    <p className={`hint ${inv.text == null ? '' : inv.ok ? 'ok' : 'bad'}`}>
      {inv.text == null ? 'This text is fingerprinted on-chain' : inv.ok ? 'This text is fingerprinted on-chain ✓ It is exactly what the assistant read.' : "This text does NOT match the on-chain fingerprint."}
      {' '}<span className="mono">{short(inv.hash)}</span>
    </p>
  </div>
}

// Result of an action. Focusable (tabIndex -1) so useAction can move the keyboard and screen reader to it; a stuck
// send shows its Try again / Check again button inside. A failed or stuck result starts with a word label, so the state
// never rests on colour alone; done texts already start with their state (Held, Paid instantly, Refused...).
const LABEL = { bad: 'Not done.', wait: 'Not finished yet.' }
const kind = m => !m?.text ? '' : !m.tone ? 'pending' : m.tone !== 'ok' ? m.tone
  : /^Held/.test(m.text) ? 'ok held' : /^Paid instantly/.test(m.text) ? 'ok instant' : /^Refused/.test(m.text) ? 'ok refused' : 'ok'

export function Status({ msg, ref }) {
  const k = kind(msg)
  return <p ref={ref} tabIndex={-1} className={`status ${k}`} role="status" aria-live="polite">
    {LABEL[msg?.tone] && <><strong>{LABEL[msg.tone]}</strong> </>}
    {msg?.text || ''}
    {msg?.again && <> <button type="button" className="small" onClick={msg.again}>{msg.hash ? 'Check again' : 'Try again'}</button></>}
  </p>
}

const STAGE = {
  sending: () => ({ text: 'Sending…' }),
  waiting: () => ({ text: 'Waiting for the network…' }),
  stuck: s => ({ tone: 'wait', text: s.hash ? OTHER.stillWaiting : why(s.error), again: s.again, hash: s.hash }),
}

// The one "send + track" for every button that sends a transaction: Sending -> Waiting for the network -> Done
// (`done`: text, or a function of the result) / Refused (plain reason) / Still waiting (with Try again / Check again).
// Focus moves to the Status (pass `ref`) when it ends or gets stuck. `busy` stays true while stuck so a second tap
// can't sign a second payment; `spinning` is for "Sending…" button labels.
export function useAction() {
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const ref = useRef(null)
  const focus = () => setTimeout(() => ref.current?.focus())
  async function go(fn, done) {
    setBusy(true); setMsg(STAGE.sending())
    const stop = listen(s => { setMsg(STAGE[s.stage](s)); if (s.stage === 'stuck') focus() })
    try { const r = await fn(); setMsg({ tone: 'ok', text: typeof done === 'function' ? done(r) : done }); return r }
    catch (x) { setMsg({ tone: 'bad', text: why(x) }) }
    finally { stop(); setBusy(false); focus() }
  }
  return { msg, setMsg, busy, spinning: busy && msg?.tone !== 'wait', go, ref }
}

// Relayer down, its RPC unreachable, or out of gas money: say so before anyone taps Send. Renders nothing without a relayer.
export function PausedBanner() {
  const [h] = usePoll(relayerHealth, 15000)
  if (!h?.down) return null
  return <p className="paused-banner" role="alert">{OTHER.paused}</p>
}
