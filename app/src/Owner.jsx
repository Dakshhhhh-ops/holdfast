import { useEffect, useRef, useState } from 'react'
import { isAddress, isHex } from 'viem'
import {
  ready, payees, usePoll, useNow, vaultBalance, heldPayments, checkPayee, pay, undo, rescue, readVault,
  fmt, toUnits, clock, left, short, nameOf, ownerAddress, setOwnerKey, ownerKey, chainNow,
  agentKey, session, grantSession, bankSecurity, revokeSession, approveHeld, demoRecoveryCode, recoveryIndex, storeKey,
  setupGuardian, pairLink, isFingerprint, guardianPkHash, sharedDemo, ownerUnfreezeLink,
} from './lib'
import { Copy, Fig, InvoiceSource, NotConnected, Roll, Status, useAction } from './parts'

export default function Owner() {
  // #owner?stranger (the intro's Try it link) opens the pay form filled in with a test stranger
  const tryLink = () => location.hash === '#owner?stranger'
  const [view, setView] = useState(() => tryLink() ? { step: 'pay', stranger: true } : { step: 'home' })
  useEffect(() => { const f = () => tryLink() && setView({ step: 'pay', stranger: true }); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const [bal, , reloadBal] = usePoll(vaultBalance)
  const [held, , reloadHeld] = usePoll(heldPayments)
  const [frozen] = usePoll(() => readVault('frozen'))
  const [win] = usePoll(() => readVault('recallWindow'), 60000)
  const [approved, setApproved] = useState({}) // assistant payments approved here: id -> releaseAt
  const home = () => { setView({ step: 'home' }); reloadBal(); reloadHeld() }
  const waiting = held?.reduce((t, p) => t + p.amount, 0n) ?? 0n
  const toUndo = held?.filter(p => !p.needsApproval && !approved[p.id])
  const [undone, setUndone] = useState(null)
  const undoneRef = useRef(null)
  // the undone row disappears with its button: say so here and keep keyboard focus on the page
  const afterUndo = () => { setUndone({ tone: 'ok', text: 'Undone. The money stayed with you.' }); home(); setTimeout(() => undoneRef.current?.focus()) }

  if (view.step === 'pay') return <PayForm stranger={view.stranger} onBack={home} onDone={r => setView({ step: 'result', r })} />
  if (view.step === 'result') return <Result r={view.r} onDone={home} />
  return (
    <section aria-labelledby="h-owner">
      <h1 id="h-owner">Your money</h1>
      <p className="balance" aria-live="polite">{bal == null ? <span className="reading">Reading balance…</span> : fmt(bal)}</p>
      {waiting > 0n && bal != null && <p className="muted">{fmt(bal - waiting)} free to spend. {fmt(waiting)} is waiting to go out.</p>}
      {bal === 0n && <p className="muted">Your account is empty.</p>}
      <NotConnected />
      {frozen
        ? <><p className="card frozen" role="status"><strong>Frozen: waiting for guardian.</strong> No money can go out until your guardian approves.</p><UnfreezeLink /></>
        : <>
          <button className="primary" onClick={() => setView({ step: 'pay' })}>Pay someone</button>
          {win != null && <p className="hint">Verified payees are paid at once. Anyone else waits {mins(win)} min, so you can undo it.</p>}
        </>}
      <a className="secondary" href="#live">Watch the live demo</a>
      <RecoveryCode />
      {held?.filter(p => p.needsApproval || approved[p.id]).map(p => <AssistantAsks key={String(p.id)} p={p} onDone={home}
        releaseAt={approved[p.id]} onApproved={t => setApproved(a => ({ ...a, [p.id]: t }))} />)}
      {toUndo && <>
        <h2 className="ledger-h">Waiting to go out</h2>
        <Status msg={undone} ref={undoneRef} />
        {sharedDemo && toUndo.length > 0 && <p className="muted">Shared demo vault: earlier visitors' payments show here.</p>}
        {toUndo.length ? <WaitingList items={toUndo} onDone={afterUndo} />
          : <p className="muted">Nothing is waiting. A payment to someone you haven't verified waits here first, so you can undo it.</p>}
      </>}
      <Assistant />
      <Rescue onDone={home} />
      <GuardianSetup />
      <DeviceKey />
    </section>
  )
}

// Owner's half of unfreezing when the guardian has their own phone: sign here, send the link, the guardian adds theirs.
function UnfreezeLink() {
  const [link, setLink] = useState('')
  const [err, setErr] = useState(null)
  const sign = () => ownerUnfreezeLink().then(setLink, e => setErr({ tone: 'bad', text: e.message }))
  return (
    <div className="card calm" role="region" aria-labelledby="h-unf">
      <h2 id="h-unf">Unfreeze with your guardian</h2>
      <p>If all is well, sign here and send the link to your guardian. Their phone adds the guardian signature. The link works for one day.</p>
      {link
        ? <><p className="mono">{link}</p><Copy text={link} what="unfreeze link" /></>
        : <button type="button" className="small" onClick={sign}>Sign unfreeze for my guardian</button>}
      <Status msg={err} />
    </div>
  )
}

const mins = sec => Math.round(Number(sec) / 60) || 1

// Plain reason a payment waits, from what this phone already knows: is the payee in the verified list?
const whyHeld = to => nameOf(to)
  ? `${nameOf(to)} is verified, but this is more than can be paid instantly.`
  : "This account isn't a verified payee."

function WaitingList({ items, onDone }) {
  const now = useNow()
  return (
    <ul className="held">
      {items.map(p => {
        const open = p.releaseAt * 1000 > now
        return (
          <li key={String(p.id)} className="row waiting">
            <div>
              <strong className="fig">{fmt(p.amount)}</strong> to {nameOf(p.to) || <span className="mono">{short(p.to)}</span>}
              <div className="muted">{open ? <><Roll text={left(p.releaseAt, now)} /> left to undo · goes out at <Fig>{clock(p.releaseAt)}</Fig></> : 'Not sent yet. It goes out only when someone sends it, and Undo still works.'}</div>
              <div className="muted">Why it waits: {whyHeld(p.to)}</div>
            </div>
            <UndoButton id={p.id} onDone={onDone} />
          </li>
        )
      })}
    </ul>
  )
}

function PayForm({ stranger, onBack, onDone }) {
  const [who, setWho] = useState(stranger ? 'other' : payees[0]?.address || 'other')
  const [addr, setAddr] = useState(stranger ? bankSecurity : '')
  const [amt, setAmt] = useState(stranger ? '0.01' : '')
  const useStranger = () => { setWho('other'); setAddr(bankSecurity); setAmt('0.01') }
  const [check, setCheck] = useState(null)
  const a = useAction()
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

  function send(e) {
    e.preventDefault()
    a.go(async () => onDone({ ...(await pay(to, toUnits(amt), name)), name }))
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
      <button type="button" className="small" onClick={useStranger}>Use a test stranger</button>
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
            : `This payee isn't verified. The money will wait ${mins(check.window)} min so you can undo it.`}
        </p>
      )}
      <button className="primary" disabled={!valid || a.busy}>{a.spinning ? 'Sending…' : `Send ${amt ? '$' + amt : ''}`}</button>
      <button type="button" className="plain" onClick={onBack}>Back</button>
      <Status msg={a.msg} ref={a.ref} />
    </form>
  )
}

function Result({ r, onDone }) {
  const now = useNow()
  const [undone, setUndone] = useState(false)
  const box = useRef(null)
  useEffect(() => { box.current?.focus() }, [undone]) // screen readers announce the result; Tab goes on to Undo
  const who = r.name || short(r.to)
  let card
  if (r.kind === 'instant') {
    card = <div className="card ok"><p className="big">Paid instantly to {who} ✓</p><p><Fig>{fmt(r.amount)}</Fig> has arrived.</p></div>
  } else if (undone) {
    card = <div className="card calm">
      <p className="entry" aria-hidden="true"><span className="struck">{fmt(r.amount)} to {who}</span></p>
      <p className="big">Payment undone.</p><p><Fig>{fmt(r.amount)}</Fig> stayed in your account.</p>
    </div>
  } else if (r.releaseAt * 1000 > now) {
    card = (
      <div className="card wait">
        <p className="big">{r.name ? 'This payment waits.' : "This payee isn't verified."} You can undo until <Fig>{clock(r.releaseAt)}</Fig>.</p>
        <p className="count" aria-hidden="true"><Roll text={left(r.releaseAt, now)} /></p>
        <p><Fig>{fmt(r.amount)}</Fig> to {who} is waiting. Why: {whyHeld(r.to)}</p>
        {!r.name && <p>Did someone rush you to pay a new account? Undo now and call them on a number you already have.</p>}
        <UndoButton id={r.id} big onDone={() => setUndone(true)} />
      </div>
    )
  } else {
    card = <div className="card calm"><p className="big">The undo time has ended.</p><p><Fig>{fmt(r.amount)}</Fig> to {who} will go out.</p></div>
  }
  return (
    <section aria-labelledby="h-res">
      <h1 id="h-res" className="sr-only">Payment result</h1>
      <div role="status" aria-live="polite" tabIndex={-1} ref={box}>{card}</div>
      <button className="plain" onClick={onDone}>Done</button>
    </section>
  )
}

function UndoButton({ id, big, onDone }) {
  const a = useAction()
  const go = () => a.go(() => undo(id), () => { onDone(); return 'Undone. The money stayed with you.' })
  return <>
    <button className={big ? 'primary undo' : 'small'} onClick={go} disabled={a.busy}>{a.spinning ? 'Undoing…' : 'Undo'}</button>
    <Status msg={a.msg} ref={a.ref} />
  </>
}

// An assistant payment to a payee outside its list (or not verified): it never goes out on its own. Once approved it
// still waits the normal undo time, so a stolen key can't approve its way past the hold.
function AssistantAsks({ p, releaseAt, onApproved, onDone }) {
  const now = useNow()
  const a = useAction()
  const card = useRef(null)
  // Bring the decision on screen (html scroll-padding keeps its buttons clear of the sticky proof bar); once
  // approved, move focus to the new card so it is announced
  useEffect(() => { releaseAt ? card.current?.focus() : card.current?.scrollIntoView({ block: 'nearest' }) }, [releaseAt])
  const who = nameOf(p.to) || <span className="mono">{short(p.to)}</span>
  if (releaseAt) return (
    <div className="card wait" role="status" aria-live="polite" tabIndex={-1} ref={card}>
      <p className="big">Approved. Leaves at <Fig>{clock(releaseAt)}</Fig> unless cancelled.</p>
      {releaseAt * 1000 > now && <p className="count" aria-hidden="true"><Roll text={left(releaseAt, now)} /></p>}
      <p><strong className="fig">{fmt(p.amount)}</strong> to {who}. Your guardian can still stop it too.</p>
      <UndoButton id={p.id} big onDone={onDone} />
    </div>
  )
  return (
    <div className="card wait" role="alert" ref={card}>
      <p className="big">Your assistant wants to pay someone it may not pay on its own.</p>
      <p><strong className="fig">{fmt(p.amount)}</strong> to {who}. Nothing goes out unless you approve.</p>
      <button className="primary" disabled={a.busy} onClick={() => a.go(() => approveHeld(p.id), t => { onApproved(t); onDone(); return '' })}>Approve</button>
      <button className="danger" disabled={a.busy} onClick={() => a.go(() => undo(p.id), () => { onDone(); return 'Cancelled. The money stayed with you.' })}>Cancel</button>
      <Status msg={a.msg} ref={a.ref} />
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
  const a = useAction(), busy = a.busy
  const go = (fn, done) => a.go(fn, () => { reload(); return done })
  const grant = () => grantSession(key, toUnits(budget), Math.floor(chainNow() / 1000 + Number(hours) * 3600), scope)
  return (
    <div className="card calm" aria-labelledby="h-asst">
      <h2 id="h-asst">Your assistant</h2>
      {s?.active && s.start * 1000 > now ? <>
        <p className="big">Starts at <Fig>{clock(s.start)}</Fig> (after the safety wait)</p>
        <p>Until then it can't pay anything. If you didn't set this up, your guardian can cancel it.</p>
        <button className="danger" disabled={busy} onClick={() => go(() => revokeSession(key), 'Stopped. Your assistant can no longer pay.')}>Stop my assistant</button>
      </> : s?.active ? <>
        <p>It can pay bills for you. The payees you picked are paid at once; anyone else waits for your OK.</p>
        <p className="big"><Fig>{fmt(s.left)}</Fig> left to spend</p>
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
      <Status msg={a.msg} ref={a.ref} />
    </div>
  )
}

function Rescue({ onDone }) {
  const [to] = usePoll(() => readVault('recoveryAddress'), 30000)
  const [sure, setSure] = useState(false)
  const a = useAction()
  const go = () => a.go(rescue, () => { onDone(); return 'Done. Everything is now at your recovery address.' }).then(() => setSure(false))
  return (
    <details className="key">
      <summary>Emergency: move all my money to safety</summary>
      <p>Sends everything to your recovery address{to ? <> <span className="mono">{short(to)}</span></> : ''}. Works even when the account is frozen.</p>
      {!sure
        ? <button type="button" className="small" onClick={() => setSure(true)} disabled={a.busy}>Send everything to my recovery address</button>
        : <button type="button" className="danger" onClick={go} disabled={a.busy}>Yes, send everything now</button>}
      <Status msg={a.msg} ref={a.ref} />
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

const SET = { same: 'This guardian key is already the one the account trusts.', now: 'Guardian set. It works right away.', queued: 'Guardian change queued: it takes effect after the undo window.' }

// The guardian's key lives on the guardian's own phone (#pair); the owner signs in only its fingerprint.
function GuardianSetup() {
  const [onChain, , reload] = usePoll(() => readVault('guardianPkHash'), 10000)
  const [fp, setFp] = useState('')
  const [bad, setBad] = useState(false)
  const a = useAction()
  const set = (pk = guardianPkHash()) => a.go(async () => {
    const before = await readVault('guardianPkHash')
    if (before.toLowerCase() === pk.toLowerCase()) return 'same'
    await setupGuardian(pk)
    return /^0x0+$/.test(before) ? 'now' : 'queued'
  }, r => { reload(); setFp(''); return SET[r] })
  function submitFp(e) {
    e.preventDefault()
    const v = fp.trim()
    setBad(!isFingerprint(v))
    if (isFingerprint(v)) set(v)
    else e.currentTarget.querySelector('input').focus()
  }
  return (
    <details className="key">
      <summary>Your guardian</summary>
      <p>{onChain && !/^0x0+$/.test(onChain) ? <>Trusted guardian key <span className="mono">{short(onChain)}</span></> : 'No guardian yet.'}</p>
      <h3>Guardian on another device</h3>
      <p>1. Send this link to your guardian. Their phone makes its own key; nothing secret is in the link.</p>
      <p className="mono">{pairLink()}</p>
      <Copy text={pairLink()} what="link" />
      <form onSubmit={submitFp} noValidate>
        <label className="field">2. Paste the fingerprint their phone shows
          <input value={fp} onChange={e => { setFp(e.target.value); setBad(false) }} className="mono" autoComplete="off" spellCheck="false"
            placeholder="0x… (64 characters)" aria-invalid={bad} aria-describedby={bad ? 'fp-bad' : undefined} />
        </label>
        {bad && <p id="fp-bad" className="hint bad">A fingerprint is 0x followed by 64 letters and numbers (0-9, a-f).</p>}
        <button type="submit" className="small" disabled={a.busy}>Use this guardian</button>
      </form>
      <button type="button" className="small" onClick={() => set()} disabled={a.busy}>Demo: keep guardian here</button>
      <Status msg={a.msg} ref={a.ref} />
    </details>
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
