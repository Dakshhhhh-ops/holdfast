import { useEffect, useMemo, useRef, useState } from 'react'
import { isHex } from 'viem'
import { ready, pub, vaultAlerts, waitingSessions, fmt, clock, nameOf, usePoll, useNow, heldPayments, readVault, guardianCancelAll, guardianUnfreeze, guardianPkHash, guardianSeed, setGuardianSeed, setupGuardian, recoverOwner, finishRecovery, short, why } from './lib'
import { HeldList, InvoiceSource, NotConnected, Status } from './parts'

export default function Guardian() {
  const [held, , reload] = usePoll(heldPayments)
  const [frozen, , reloadFrozen] = usePoll(() => readVault('frozen'))
  const [gk, , reloadGk] = usePoll(() => readVault('guardianPkHash'), 10000)
  const unset = gk && /^0x0+$/.test(gk)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)

  async function cancelAll() {
    setBusy(true); setMsg({ text: 'Signing with your guardian key and stopping every waiting payment…' })
    try {
      const r = await guardianCancelAll()
      setMsg({ tone: 'ok', text: `Done. ${r.count ?? 'All'} waiting payment(s) cancelled and the account is frozen. Your next guardian key is ready.` })
      reload(); reloadFrozen()
    } catch (x) { setMsg({ tone: 'bad', text: `That didn't work: ${why(x)}` }) }
    finally { setBusy(false) }
  }

  async function approveUnfreeze() {
    setBusy(true); setMsg({ text: 'Approving unfreeze with the owner…' })
    try { await guardianUnfreeze(); setMsg({ tone: 'ok', text: 'Unfrozen. The owner can pay again.' }); reloadFrozen() }
    catch (x) { setMsg({ tone: 'bad', text: `That didn't work: ${why(x)}` }) }
    finally { setBusy(false) }
  }

  async function setUp() {
    setBusy(true); setMsg({ text: 'The owner is approving this phone as guardian…' })
    try { await setupGuardian(); setMsg({ tone: 'ok', text: 'You are now the guardian. It works right away.' }); reloadGk() }
    catch (x) { setMsg({ tone: 'bad', text: `That didn't work: ${why(x)}` }) }
    finally { setBusy(false) }
  }

  return (
    <section aria-labelledby="h-g">
      <h1 id="h-g">Guardian</h1>
      <p className="lede">You can stop waiting payments and freeze the account. You can never move money.</p>
      <NotConnected />
      {frozen && <p className="card frozen" role="status">The account is frozen. Nothing goes out until you and the owner both approve unfreezing.</p>}
      <h2>Waiting payments{held ? ` (${held.length})` : ''}</h2>
      <HeldList items={held} />
      <NewAssistants />
      {unset
        ? <button className="primary" onClick={setUp} disabled={busy}>{busy ? 'Setting up…' : 'Set up guardian'}</button>
        : frozen
        ? <button className="primary" onClick={approveUnfreeze} disabled={busy}>{busy ? 'Approving…' : 'Approve unfreeze'}</button>
        : <button className="danger" onClick={cancelAll} disabled={busy}>{busy ? 'Cancelling…' : 'Cancel all & freeze'}</button>}
      <Status msg={msg} />
      {frozen && !unset && <Recover setMsg={setMsg} onDone={() => { reload(); reloadFrozen() }} />}
      <Alerts />
      <GuardianKey />
    </section>
  )
}

function GuardianKey() {
  const [v, setV] = useState(0)
  const pk = useMemo(() => guardianPkHash(), [v])
  const [onChain] = usePoll(() => readVault('guardianPkHash'), 10000)
  const [show, setShow] = useState(false)
  const [imp, setImp] = useState('')
  const match = onChain && onChain.toLowerCase() === pk.toLowerCase()
  function use() {
    if (!isHex(imp.trim()) || imp.trim().length !== 66) return
    setGuardianSeed(imp.trim()); setImp(''); setV(x => x + 1)
  }
  return (
    <details className="key">
      <summary>Guardian key (quantum-safe)</summary>
      <p>Fingerprint <span className="mono">{short(pk)}</span></p>
      {onChain && <p className={`hint ${match ? 'ok' : 'bad'}`}>{match ? 'This is the guardian key the account trusts.' : `The account trusts a different key (${short(onChain)}).`}</p>}
      <p className="muted">Each key works once. After you use it, the next one is made here automatically.</p>
      <button type="button" className="small" onClick={() => setShow(s => !s)}>{show ? 'Hide backup code' : 'Show backup code'}</button>
      {show && <p className="mono secret">{guardianSeed()}</p>}
      <label className="field">Restore from a backup code
        <input value={imp} onChange={e => setImp(e.target.value)} className="mono" autoComplete="off" spellCheck="false" placeholder="0x… (64 characters)" />
      </label>
      <button type="button" className="small" onClick={use}>Use this code</button>
    </details>
  )
}

// The owner's key is lost or stolen: their recovery code plus this guardian key move the account to a new owner key.
// Neither works alone. It waits the recall window, and cancel-all in that wait kills it.
function Recover({ setMsg, onDone }) {
  const now = useNow()
  const [r, , reload] = usePoll(() => readVault('pendingRecovery'), 4000)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  async function go(fn, text) {
    setBusy(true); setMsg(null)
    try { await fn(); setMsg({ tone: 'ok', text }); setCode(''); reload(); onDone() }
    catch (x) { setMsg({ tone: 'bad', text: `That didn't work: ${why(x)}` }) }
    finally { setBusy(false) }
  }
  const queued = r && !/^0x0+$/.test(r.newOwner)
  return (
    <div className="card calm" aria-labelledby="h-rec">
      <h2 id="h-rec">Help recover the account</h2>
      {queued ? <>
        <p className="big">Moving to a new owner key at {clock(r.eta)}</p>
        <p>New key <span className="mono">{short(r.newOwner)}</span>. Until then the account stays frozen. If the owner didn't ask for this, stop it now.</p>
        {Number(r.eta) * 1000 <= now
          ? <button className="primary" disabled={busy} onClick={() => go(finishRecovery, 'Done. The new key owns the account and it is unfrozen. Old signatures no longer work.')}>Finish recovery</button>
          : <button className="danger" disabled={busy} onClick={() => go(guardianCancelAll, 'Stopped. The recovery is cancelled and the account stays frozen.')}>Stop this recovery</button>}
      </> : <>
        <p>If the owner's phone is lost or their key was stolen: with the owner next to you, they type their recovery code here. A new key takes over after the safety wait.</p>
        <label className="field">Owner's recovery code
          <input value={code} onChange={e => setCode(e.target.value.trim())} className="mono" autoComplete="off" spellCheck="false" placeholder="0x… (64 characters)" />
        </label>
        <button className="primary" disabled={busy || code.length !== 66} onClick={() => go(() => recoverOwner(code), 'Started. The new key takes over after the safety wait.')}>Help recover the account</button>
      </>}
    </div>
  )
}

// A session grant waits out the recall window: if the owner didn't make it, cancel-all kills it.
function NewAssistants() {
  const [list] = usePoll(waitingSessions, 5000)
  if (!list?.length) return null
  return <div className="card wait" role="alert">
    {list.map(s => <p key={s.key}>A new assistant <span className="mono">{short(s.key)}</span> may spend up to <strong>{fmt(s.budget)}</strong> from {clock(s.start)}. If the owner didn't set this up, cancel all now.</p>)}
  </div>
}

const who = a => nameOf(a) || short(a)
const SAY = {
  Held: a => `${fmt(a.amount)} to ${who(a.to)} is waiting until ${clock(a.releaseAt)}.`,
  AgentHeld: a => `The assistant wants to pay ${fmt(a.amount)} to ${who(a.to)}.`,
  Approved: a => `An assistant payment was approved. It leaves at ${clock(a.releaseAt)}.`,
  SessionGranted: a => `A new assistant may spend up to ${fmt(a.budget)}.`,
  SettingsQueued: () => 'Someone asked to loosen the account settings.',
  RecoveryQueued: a => `Someone started moving the account to a new owner key (${short(a.newOwner)}) at ${clock(a.eta)}.`,
}
// Watches the vault while this screen is open: an undo window only helps if someone hears about the payment.
function Alerts() {
  const [text, setText] = useState('')
  const [invoices, setInvoices] = useState([]) // invoiceHash of each new assistant hold: show what it read
  const [perm, setPerm] = useState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission)
  const [armed, setArmed] = useState(false)
  const audio = useRef(null), from = useRef(null)
  useEffect(() => {
    if (!ready) return
    const t = setInterval(async () => {
      try {
        const head = await pub.getBlockNumber()
        if (from.current == null || head < from.current) { from.current ??= head + 1n; return }
        const evs = await vaultAlerts(from.current, head)
        from.current = head + 1n
        if (!evs.length) return
        const msg = evs.map(e => SAY[e.eventName](e.args)).join(' ')
        setText(msg)
        setInvoices(evs.filter(e => e.eventName === 'AgentHeld').map(e => e.args.invoiceHash))
        if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification('Holdfast guardian', { body: msg })
        const ctx = audio.current, o = ctx?.createOscillator()
        if (o) { o.frequency.value = 880; o.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.25) }
      } catch {}
    }, 4000)
    return () => clearInterval(t)
  }, [])
  async function turnOn() {
    audio.current ??= new AudioContext() // browsers only allow sound after a tap
    setArmed(true)
    if (perm !== 'unsupported') setPerm(await Notification.requestPermission())
  }
  return <div className="card calm">
    <h2>Alerts</h2>
    <p>While this screen is open it watches for new waiting payments, approvals, new assistants and settings changes.</p>
    {!armed && <button type="button" className="small" onClick={turnOn}>Turn on alerts (notification and sound)</button>}
    {perm === 'denied' && <p className="hint bad">Notifications are blocked in this browser. Alerts still show here.</p>}
    <p className="big" role="alert" aria-live="assertive">{text}</p>
    {invoices.map(h => <InvoiceSource key={h} hash={h} />)}
  </div>
}
