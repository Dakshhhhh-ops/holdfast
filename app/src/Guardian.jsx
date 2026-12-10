import { useEffect, useMemo, useRef, useState } from 'react'
import { isHex } from 'viem'
import { ready, pub, vaultAlerts, waitingSessions, fmt, clock, left, nameOf, usePoll, useNow, heldPayments, readVault, guardianCancelAll, guardianUnfreeze, guardianPkHash, guardianSeed, setGuardianSeed, syncGuardianSeed, setupGuardian, recoverOwner, finishRecovery, short, D, pairGuardianKey } from './lib'
import { readUnfreeze } from './unfreeze-link.js'
import { Copy, Fig, HeldList, InvoiceSource, NotConnected, Roll, Status, useAction } from './parts'

export default function Guardian() {
  const [held, , reload] = usePoll(heldPayments)
  const [frozen, , reloadFrozen] = usePoll(() => readVault('frozen'))
  const [gk, , reloadGk] = usePoll(() => readVault('guardianPkHash'), 10000)
  const unset = gk && /^0x0+$/.test(gk)
  const total = held?.reduce((t, p) => t + p.amount, 0n)
  const a = useAction()
  const cancelAll = () => a.go(guardianCancelAll, r => {
    reload(); reloadFrozen()
    return `Done. ${r.count ?? 'All'} waiting payment(s) cancelled and the account is frozen. Your next guardian key is ready. Now call the owner.`
  })
  const approveUnfreeze = () => a.go(guardianUnfreeze, () => { reloadFrozen(); return 'Unfrozen. The owner can pay again.' })
  // #guardian?unfreeze=…: the owner signed on their own phone; this phone adds the guardian half
  const [approval, setApproval] = useState(() => readUnfreeze(location.hash))
  useEffect(() => { const f = () => setApproval(readUnfreeze(location.hash)); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f) }, [])
  const unfreezeFromLink = () => a.go(() => guardianUnfreeze(approval), () => {
    reloadFrozen(); setApproval(null); history.replaceState(null, '', '#guardian') // the link is used up
    return 'Unfrozen. The owner can pay again.'
  })
  const setUp = () => a.go(setupGuardian, () => { reloadGk(); return 'You are now the guardian. It works right away.' })

  return (
    <section aria-labelledby="h-g">
      <h1 id="h-g">Guardian</h1>
      <p className="lede">You can stop waiting payments and freeze the account. You can never move money.</p>
      <NotConnected />
      {frozen
        ? <div className="card frozen" role="status">
          <p className="big">The account is frozen.</p>
          <p>Nothing goes out until you and the owner both approve unfreezing. What to do next:</p>
          <ol>
            <li>Call the owner on a number you already know, not one from a message.</li>
            <li>If the owner made these payments and all is well, approve unfreeze together.</li>
            <li>If the owner's phone is lost or their key was stolen, use Help recover the account below.</li>
          </ol>
        </div>
        : <Waiting held={held} total={total} />}
      <NewAssistants />
      {unset
        ? <>
          <p>No guardian yet. The owner sends the guardian a pairing link (My money, Your guardian), or <a href="#pair">make a guardian key on this phone</a>.</p>
          <button className="primary" onClick={setUp} disabled={a.busy}>{a.spinning ? 'Setting up…' : 'Demo: keep guardian here'}</button>
        </>
        : frozen && approval
        ? <div className="card calm">
          <p className="big">The owner approved unfreezing.</p>
          <p>Only add yours if you spoke to the owner on a number you already know.</p>
          <button className="primary" onClick={unfreezeFromLink} disabled={a.busy}>{a.spinning ? 'Unfreezing…' : 'Add my signature and unfreeze'}</button>
        </div>
        : frozen
        ? <button className="primary" onClick={approveUnfreeze} disabled={a.busy}>{a.spinning ? 'Approving…' : 'Approve unfreeze'}</button>
        : <>
          <button className="danger" onClick={cancelAll} disabled={a.busy} aria-describedby="cancel-what">{a.spinning ? 'Cancelling…' : 'Cancel all & freeze'}</button>
          <p id="cancel-what" className="muted">This stops every waiting payment{held?.length ? ` (${held.length}, ${fmt(total)})` : ''} and every new assistant still in its wait, then freezes the account. Nothing goes out until you and the owner both approve unfreezing. The owner sends any real payment again.</p>
        </>}
      <Status msg={a.msg} ref={a.ref} />
      <h2 className="ledger-h">Waiting payments{held ? ` (${held.length})` : ''}</h2>
      <HeldList items={held} />
      {frozen && !unset && <Recover act={a} onDone={() => { reload(); reloadFrozen() }} />}
      <Alerts />
      <GuardianKey />
    </section>
  )
}

// #pair?vault=…&chain=…, opened on the guardian's own phone. The key is made and kept here; only its fingerprint
// (the guardianPkHash the vault stores) is shown, for the owner to paste. The link carries no secret.
export function Pair() {
  const q = new URLSearchParams(location.hash.split('?')[1] || '')
  const vault = q.get('vault'), chainId = q.get('chain')
  const wrong = (vault && vault.toLowerCase() !== (D.vault || '').toLowerCase()) || (chainId && Number(chainId) !== D.chainId)
  const pk = useMemo(() => wrong ? null : pairGuardianKey(), [wrong])
  const [onChain] = usePoll(() => readVault('guardianPkHash'), 5000)
  const paired = pk && onChain?.toLowerCase() === pk.toLowerCase()
  return (
    <section aria-labelledby="h-pair">
      <h1 id="h-pair">Be the guardian on this phone</h1>
      <NotConnected />
      {wrong ? <p className="card bad" role="alert">This link is for a different account ({short(vault)}). Ask the owner for a new link.</p> : <>
        <p className="lede">This phone made its own guardian key. The key never leaves this phone. The owner only needs its fingerprint.</p>
        <ol>
          <li>
            <h2 id="h-fp">Send this fingerprint to the owner</h2>
            <p className="mono card" aria-labelledby="h-fp">{pk}</p>
            <Copy text={pk} what="fingerprint" />
            <p>Or read it out to them.</p>
          </li>
          <li>
            <h2>The owner adds it</h2>
            <p>On their phone: My money, Your guardian. They paste the fingerprint there.</p>
            <p className={`hint ${paired ? 'ok' : ''}`} role="status">{paired ? 'Paired. The account trusts this phone as its guardian.' : 'Waiting for the owner to add this fingerprint.'}</p>
          </li>
          <li>
            <h2>Back up this key</h2>
            <p>On the <a href="#guardian">Guardian screen</a>: Guardian key, Show backup code. Write it on paper and keep it somewhere safe.</p>
          </li>
          <li>
            <h2>Keep this phone</h2>
            <p>From the Guardian screen it can cancel waiting payments and freeze the account. It can never move money.</p>
          </li>
        </ol>
        <p><a href="#guardian">Open the Guardian screen</a></p>
      </>}
    </section>
  )
}

function GuardianKey() {
  const [v, setV] = useState(0)
  const [onChain] = usePoll(syncGuardianSeed, 10000)
  const pk = useMemo(() => guardianPkHash(), [v, onChain])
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
function Recover({ act, onDone }) {
  const now = useNow()
  const [r, , reload] = usePoll(() => readVault('pendingRecovery'), 4000)
  const [code, setCode] = useState('')
  const busy = act.busy
  // shares the guardian screen's status line (above), so the result is announced in one place
  const go = (fn, text) => act.go(fn, () => { setCode(''); reload(); onDone(); return text })
  const queued = r && !/^0x0+$/.test(r.newOwner)
  return (
    <div className="card calm" aria-labelledby="h-rec">
      <h2 id="h-rec">Help recover the account</h2>
      {queued ? <>
        <p className="big">Moving to a new owner key at <Fig>{clock(r.eta)}</Fig></p>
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

// What is waiting and when the first one leaves, above the one button that stops it all.
function Waiting({ held, total }) {
  const now = useNow()
  if (!held?.length) return null
  const next = held.filter(p => !p.needsApproval && p.releaseAt * 1000 > now).sort((x, y) => Number(x.releaseAt - y.releaseAt))[0]
  return <div className="card wait">
    <p className="big">{held.length} payment{held.length === 1 ? '' : 's'} waiting, <Fig>{fmt(total)}</Fig> in all</p>
    <p>{next ? <>The first leaves at <Fig>{clock(next.releaseAt)}</Fig>, in <strong><Roll text={left(next.releaseAt, now)} /></strong>.</> : 'None will leave without the owner.'} If the owner didn't make these, cancel all now.</p>
  </div>
}

// A session grant waits out the recall window: if the owner didn't make it, cancel-all kills it.
function NewAssistants() {
  const [list] = usePoll(waitingSessions, 5000)
  if (!list?.length) return null
  return <div className="card wait" role="alert">
    {list.map(s => <p key={s.key}>A new assistant <span className="mono">{short(s.key)}</span> may spend up to <strong className="fig">{fmt(s.budget)}</strong> from <Fig>{clock(s.start)}</Fig>. If the owner didn't set this up, cancel all now.</p>)}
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
    {armed && perm === 'denied' && <p className="hint bad">Notifications are blocked in this browser. Alerts still show here.</p>}
    <p className="big" role="alert" aria-live="assertive">{text}</p>
    {invoices.map(h => <InvoiceSource key={h} hash={h} />)}
  </div>
}
