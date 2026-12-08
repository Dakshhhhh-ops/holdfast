import { useMemo, useState } from 'react'
import { isHex } from 'viem'
import { usePoll, heldPayments, readVault, guardianCancelAll, guardianUnfreeze, guardianPkHash, guardianSeed, setGuardianSeed, setupGuardian, short, why } from './lib'
import { HeldList, NotConnected, Status } from './parts'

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
      {unset
        ? <button className="primary" onClick={setUp} disabled={busy}>{busy ? 'Setting up…' : 'Set up guardian'}</button>
        : frozen
        ? <button className="primary" onClick={approveUnfreeze} disabled={busy}>{busy ? 'Approving…' : 'Approve unfreeze'}</button>
        : <button className="danger" onClick={cancelAll} disabled={busy}>{busy ? 'Cancelling…' : 'Cancel all & freeze'}</button>}
      <Status msg={msg} />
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
