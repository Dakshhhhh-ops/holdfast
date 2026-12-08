import { useEffect, useRef, useState } from 'react'
import { isAddress, isHex } from 'viem'
import {
  ready, payees, usePoll, useNow, vaultBalance, heldPayments, checkPayee, pay, undo, rescue, readVault,
  fmt, toUnits, clock, left, short, nameOf, why, ownerAddress, setOwnerKey, ownerKey, chainNow,
  agentKey, session, grantSession, revokeSession, approveHeld, demoRecoveryCode, recoveryIndex, storeKey,
} from './lib'
import { HeldList, InvoiceSource, NotConnected, Status } from './parts'

export default function Owner() {
  const [view, setView] = useState({ step: 'home' })
  const [bal, , reloadBal] = usePoll(vaultBalance)
  const [held, , reloadHeld] = usePoll(heldPayments)
  const [frozen] = usePoll(() => readVault('frozen'))
  const [approved, setApproved] = useState({}) // assistant payments approved here: id -> releaseAt
  const home = () => { setView({ step: 'home' }); reloadBal(); reloadHeld() }

  if (view.step === 'pay') return <PayForm onBack={home} onDone={r => setView({ step: 'result', r })} />
  if (view.step === 'result') return <Result r={view.r} onDone={home} />
  return (
    <section aria-labelledby="h-owner">
      <h1 id="h-owner">Your money</h1>
      <p className="balance" aria-live="polite">{fmt(bal)}</p>
      <NotConnected />
      {frozen
        ? <p className="card frozen" role="status"><strong>Frozen: waiting for guardian.</strong> No money can go out until your guardian approves.</p>
        : <button className="primary" onClick={() => setView({ step: 'pay' })}>Pay someone</button>}
      <RecoveryCode />
      {held?.filter(p => p.needsApproval || approved[p.id]).map(p => <AssistantAsks key={String(p.id)} p={p} onDone={home}
        releaseAt={approved[p.id]} onApproved={t => setApproved(a => ({ ...a, [p.id]: t }))} />)}
      {held?.some(p => !p.needsApproval && !approved[p.id]) && <>
        <h2>Waiting to go out</h2>
        <HeldList items={held.filter(p => !p.needsApproval && !approved[p.id])} action={p => <UndoButton id={p.id} onDone={home} />} />
      </>}
      <Assistant />
      <Rescue onDone={home} />
      <DeviceKey />
    </section>
  )
}

function PayForm({ onBack, onDone }) {
  const [who, setWho] = useState(payees[0]?.address || 'other')
  const [addr, setAddr] = useState('')
  const [amt, setAmt] = useState('')
  const [check, setCheck] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const to = who === 'other' ? addr.trim() : who
  const name = nameOf(to)
  const valid = isAddress(to) && Number(amt) > 0

  useEffect(() => {
    setCheck(null)
    if (!valid || !ready) return
    let on = true
    const t = setTimeout(() => checkPayee(to, toUnits(amt)).then(c => on && setCheck(c), () => {}), 300)
    return () => { on = false; clearTimeout(t) }
  }, [to, amt])

  async function send(e) {
    e.preventDefault()
    setBusy(true); setMsg({ text: 'Sending…' })
    try { onDone({ ...(await pay(to, toUnits(amt), name)), name }) }
    catch (x) { setMsg({ tone: 'bad', text: `That didn't go through. Nothing was sent. (${why(x)})` }) }
    finally { setBusy(false) }
  }

  return (
    <form onSubmit={send} aria-labelledby="h-pay">
      <h1 id="h-pay">Pay someone</h1>
      <fieldset>
        <legend>Who are you paying?</legend>
        {payees.map(p => (
          <label key={p.address} className="choice">
            <input type="radio" name="who" checked={who === p.address} onChange={() => setWho(p.address)} />
            <span>{p.name}</span>
          </label>
        ))}
        <label className="choice">
          <input type="radio" name="who" checked={who === 'other'} onChange={() => setWho('other')} />
          <span>Someone else</span>
        </label>
      </fieldset>
      {who === 'other' && (
        <label className="field">Their account number
          <input value={addr} onChange={e => setAddr(e.target.value)} placeholder="Paste it here (starts with 0x)" autoComplete="off" spellCheck="false" className="mono" />
          {addr && !isAddress(addr.trim()) && <span className="hint bad">That account number doesn't look right.</span>}
          {name && <span className="hint">This is {name}.</span>}
        </label>
      )}
      <label className="field">How much?
        <span className="money-in"><span aria-hidden="true">$</span>
          <input inputMode="decimal" value={amt} onChange={e => setAmt(e.target.value.replace(/[^0-9.]/g, ''))} placeholder="0.00" />
        </span>
      </label>
      {check && (
        <p className={`hint ${check.instant ? 'ok' : 'wait'}`}>
          {check.instant
            ? `${name || 'This payee'} is verified. The money arrives right away.`
            : `This payee isn't verified. The money will wait ${Math.round(check.window / 60) || 1} min so you can undo it.`}
        </p>
      )}
      <button className="primary" disabled={!valid || busy}>{busy ? 'Sending…' : `Send ${amt ? '$' + amt : ''}`}</button>
      <button type="button" className="plain" onClick={onBack}>Back</button>
      <Status msg={msg} />
    </form>
  )
}

function Result({ r, onDone }) {
  const now = useNow()
  const [undone, setUndone] = useState(false)
  const who = r.name || short(r.to)
  let card
  if (r.kind === 'instant') {
    card = <div className="card ok"><p className="big">Paid instantly to {who} ✓</p><p>{fmt(r.amount)} has arrived.</p></div>
  } else if (undone) {
    card = <div className="card calm"><p className="big">Payment undone.</p><p>{fmt(r.amount)} stayed in your account.</p></div>
  } else if (r.releaseAt * 1000 > now) {
    card = (
      <div className="card wait">
        <p className="big">This payee isn't verified. You can undo until {clock(r.releaseAt)}.</p>
        <p className="count" aria-hidden="true">{left(r.releaseAt, now)}</p>
        <p>{fmt(r.amount)} to {who} is waiting.</p>
        <UndoButton id={r.id} big onDone={() => setUndone(true)} />
      </div>
    )
  } else {
    card = <div className="card calm"><p className="big">The undo time has ended.</p><p>{fmt(r.amount)} to {who} will go out.</p></div>
  }
  return (
    <section aria-labelledby="h-res">
      <h1 id="h-res" className="sr-only">Payment result</h1>
      <div role="status" aria-live="polite">{card}</div>
      <button className="plain" onClick={onDone}>Done</button>
    </section>
  )
}

function UndoButton({ id, big, onDone }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  async function go() {
    setBusy(true); setErr('')
    try { await undo(id); onDone() } catch (x) { setErr(`Couldn't undo: ${why(x)}`) } finally { setBusy(false) }
  }
  return <>
    <button className={big ? 'primary undo' : 'small'} onClick={go} disabled={busy}>{busy ? 'Undoing…' : 'Undo'}</button>
    {err && <p className="hint bad" role="alert">{err}</p>}
  </>
}

// An assistant payment to a payee outside its list (or not verified): it never goes out on its own. Once approved it
// still waits the normal undo time, so a stolen key can't approve its way past the hold.
function AssistantAsks({ p, releaseAt, onApproved, onDone }) {
  const now = useNow()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  async function go(fn, done) {
    setBusy(true); setMsg(null)
    try { done(await fn(p.id)); onDone() } catch (x) { setMsg({ tone: 'bad', text: `That didn't work: ${why(x)}` }) } finally { setBusy(false) }
  }
  const card = useRef(null)
  // Bring the decision on screen; html scroll-padding keeps its buttons clear of the sticky proof bar
  useEffect(() => { card.current?.scrollIntoView({ block: 'nearest' }) }, [])
  const who = nameOf(p.to) || <span className="mono">{short(p.to)}</span>
  if (releaseAt) return (
    <div className="card wait" role="status" aria-live="polite">
      <p className="big">Approved. Leaves at {clock(releaseAt)} unless cancelled.</p>
      {releaseAt * 1000 > now && <p className="count" aria-hidden="true">{left(releaseAt, now)}</p>}
      <p><strong>{fmt(p.amount)}</strong> to {who}. Your guardian can still stop it too.</p>
      <UndoButton id={p.id} big onDone={onDone} />
    </div>
  )
  return (
    <div className="card wait" role="alert" ref={card}>
      <p className="big">Your assistant wants to pay someone it may not pay on its own.</p>
      <p><strong>{fmt(p.amount)}</strong> to {who}. Nothing goes out unless you approve.</p>
      <button className="primary" disabled={busy} onClick={() => go(approveHeld, onApproved)}>Approve</button>
      <button className="danger" disabled={busy} onClick={() => go(undo, () => setMsg({ tone: 'ok', text: 'Cancelled. The money stayed with you.' }))}>Cancel</button>
      <Status msg={msg} />
      {/* the invoice can be long: keep both choices above it so neither ends up behind the proof bar */}
      <InvoiceSource id={p.id} />
    </div>
  )
}

// Payees the assistant may pay at once unless the owner changes it (same default as agent/grant-session.mjs)
const DEFAULT_SCOPE = ['Kestrel Pharmacy', 'Kestrel Haulage']

function Assistant() {
  const now = useNow()
  const [key, setKey] = useState(agentKey())
  const [scope, setScope] = useState(() => payees.filter(p => DEFAULT_SCOPE.includes(p.name)).map(p => p.address))
  const [s, , reload] = usePoll(() => isAddress(key) ? session(key) : Promise.resolve(null), 5000)
  const [budget, setBudget] = useState('1.00')
  const [hours, setHours] = useState('24')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  async function go(fn, done) {
    setBusy(true); setMsg(null)
    try { await fn(); setMsg({ tone: 'ok', text: done }); reload() } catch (x) { setMsg({ tone: 'bad', text: `That didn't work: ${why(x)}` }) } finally { setBusy(false) }
  }
  const grant = () => grantSession(key, toUnits(budget), Math.floor(chainNow() / 1000 + Number(hours) * 3600), scope)
  return (
    <div className="card calm" aria-labelledby="h-asst">
      <h2 id="h-asst">Your assistant</h2>
      {s?.active && s.start * 1000 > now ? <>
        <p className="big">Starts at {clock(s.start)} (after the safety wait)</p>
        <p>Until then it can't pay anything. If you didn't set this up, your guardian can cancel it.</p>
        <button className="danger" disabled={busy} onClick={() => go(() => revokeSession(key), 'Stopped. Your assistant can no longer pay.')}>Stop my assistant</button>
      </> : s?.active ? <>
        <p>It can pay bills for you. The payees you picked are paid at once; anyone else waits for your OK.</p>
        <p className="big">{fmt(s.left)} left to spend</p>
        <p>Allowed until {new Date(s.expiry * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}</p>
        <button className="danger" disabled={busy} onClick={() => go(() => revokeSession(key), 'Stopped. Your assistant can no longer pay.')}>Stop my assistant</button>
      </> : <>
        <p>Let your assistant pay bills, up to a limit you choose.</p>
        <label className="field">Assistant's address
          <input value={key} onChange={e => setKey(e.target.value.trim())} className="mono" autoComplete="off" spellCheck="false" placeholder="0x…" />
        </label>
        <label className="field">Spending limit
          <span className="money-in"><span aria-hidden="true">$</span>
            <input inputMode="decimal" value={budget} onChange={e => setBudget(e.target.value.replace(/[^0-9.]/g, ''))} />
          </span>
        </label>
        <label className="field">For how many hours?
          <input inputMode="numeric" value={hours} onChange={e => setHours(e.target.value.replace(/[^0-9]/g, ''))} />
        </label>
        <fieldset>
          <legend>Who may it pay right away?</legend>
          {payees.map(p => (
            <label key={p.address} className="choice">
              <input type="checkbox" checked={scope.includes(p.address)}
                onChange={e => setScope(s => e.target.checked ? [...s, p.address] : s.filter(a => a !== p.address))} />
              <span>{p.name}</span>
            </label>
          ))}
          <p className="hint">Anyone else, even a verified payee, waits for your OK.</p>
        </fieldset>
        <button className="primary" disabled={busy || !isAddress(key) || !(Number(budget) > 0) || !(Number(hours) > 0)}
          onClick={() => go(grant, 'Done. Your assistant can start after the safety wait.')}>Let my assistant pay bills</button>
      </>}
      <Status msg={msg} />
    </div>
  )
}

function Rescue({ onDone }) {
  const [to] = usePoll(() => readVault('recoveryAddress'), 30000)
  const [sure, setSure] = useState(false)
  const [msg, setMsg] = useState(null)
  async function go() {
    setMsg({ text: 'Sending everything…' })
    try { await rescue(); setMsg({ tone: 'ok', text: 'Done. Everything is now at your recovery address.' }); onDone() }
    catch (x) { setMsg({ tone: 'bad', text: `That didn't work: ${why(x)}` }) }
    setSure(false)
  }
  return (
    <details className="key">
      <summary>Emergency: move all my money to safety</summary>
      <p>Sends everything to your recovery address{to ? <> <span className="mono">{short(to)}</span></> : ''}. Works even when the account is frozen.</p>
      {!sure
        ? <button type="button" className="small" onClick={() => setSure(true)}>Send everything to my recovery address</button>
        : <button type="button" className="danger" onClick={go}>Yes, send everything now</button>}
      <Status msg={msg} />
    </details>
  )
}

// Shown once at setup: the code the vault committed to. With the guardian it moves the account to a new key.
function RecoveryCode() {
  const code = demoRecoveryCode()
  const [seen, setSeen] = useState(!!localStorage.getItem(storeKey('recoveryCodeSeen')))
  const [i] = usePoll(() => seen || !code ? Promise.resolve(null) : recoveryIndex(code), 30000)
  if (seen || i == null) return null
  return (
    <div className="card wait" role="region" aria-labelledby="h-code">
      <h2 id="h-code">Your recovery code</h2>
      <p>Write it on paper and keep it away from this phone. If this phone is lost or its key is stolen, you and your guardian can move the account to a new key with it. It is shown only once.</p>
      <p className="mono secret">{code}</p>
      <button className="primary" onClick={() => { localStorage.setItem(storeKey('recoveryCodeSeen'), '1'); setSeen(true) }}>I wrote it down</button>
    </div>
  )
}

function DeviceKey() {
  const [addr, setAddr] = useState(ownerAddress())
  const [show, setShow] = useState(false)
  const [owner] = usePoll(() => readVault('owner'), 30000)
  const [imp, setImp] = useState('')
  const mismatch = owner && owner.toLowerCase() !== addr.toLowerCase()
  function use() {
    if (!isHex(imp.trim()) || imp.trim().length !== 66) return
    setOwnerKey(imp.trim()); setAddr(ownerAddress()); setImp('')
  }
  return (
    <details className="key">
      <summary>Signing key on this phone</summary>
      <p>Approves your payments. Address <span className="mono">{short(addr)}</span></p>
      {mismatch && <p className="hint bad">This key doesn't control this account (owner is {short(owner)}).</p>}
      <button type="button" className="small" onClick={() => setShow(s => !s)}>{show ? 'Hide key' : 'Show key'}</button>
      {show && <p className="mono secret">{ownerKey()}</p>}
      <label className="field">Use a different key
        <input value={imp} onChange={e => setImp(e.target.value)} className="mono" autoComplete="off" spellCheck="false" placeholder="0x… (64 characters)" />
      </label>
      <button type="button" className="small" onClick={use}>Use this key</button>
    </details>
  )
}
