import { createContext, useContext, useId, useState } from 'react'
import {
  D, knownPayees, pay, drain, guardianCancelAll, guardianUnfreeze, direct, bankSecurity, thief,
  regAbi, toUnits, fmt, short, txUrl, ownerKey, ownerAddress, payeeInfo, addMoney, setupGuardian, readVault, guardianPkHash, syncGuardianSeed,
} from './lib'
import { NotConnected, Status, useAction } from './parts'
import './demo-story.css'

const addrOf = name => knownPayees.find(p => p.name === name)?.address
const need = (a, what) => { if (!a) throw new Error(`Add ${what} to deployments.json`); return a }
// Button amounts. A small-budget deploy writes smaller ones into deployments.json (scripts/deploy-aevum.mjs --small).
const A = { add: 1, scam: 1, pharmacy: 0.18, northgate: 0.5, drain: 0.1, ...D.demo }
const $ = v => fmt(toUnits(v))
// Outcome tag for a finished button, read from its real result text (or the button's own `outcome`).
const outcomeOf = t => /^Refused/.test(t) ? 'Refused' : /cancelled/.test(t) ? 'Cancelled' : /Paid instantly/.test(t) ? 'Instant' : /Held/.test(t) ? 'Held' : 'Done'
const STEPS = { 0: 2, 1: 3, 2: 1, 3: 2, 4: 3, 5: 1 } // buttons per scene; a scene is done when all of them succeeded
const TITLES = { 0: 'Set up', 1: 'Bank-security scam', 2: 'Pharmacy, instantly', 3: 'Lookalike name', 4: 'Q-Day: the owner key is stolen', 5: 'Bonded scammer over the bond' }
let kept = {} // this page load's results, so switching tabs and back keeps the progress
const Story = createContext(null)
const SceneN = createContext('0')
const said = r => r.kind === 'instant' ? 'Paid instantly.' : 'Held: it waits so it can be undone.'

export default function Demo() {
  const [showKey, setShowKey] = useState(false)
  const [res, setRes] = useState(kept)
  const record = (key, r) => setRes(o => (kept = { ...o, [key]: r }))
  const okIn = n => Object.entries(res).filter(([k, r]) => k.startsWith(`${n}:`) && r.ok).length
  const done = n => okIn(n) >= STEPS[n]
  const finished = [1, 2, 3, 4, 5].filter(done).length
  const next = [0, 1, 2, 3, 4, 5].find(n => !done(n))
  const go = n => document.getElementById(`scene-${n}`)?.focus()
  return (
    <section aria-labelledby="h-d">
      <h1 id="h-d">Try it</h1>
      <p className="lede">Five short scenes, about 2 minutes. Every button sends a real transaction; the proof strip below lists each one. Start with the set-up.</p>
      <NotConnected />
      <div className="story-progress">
        <p><strong>{finished} of 5</strong> scenes done{next == null ? '. All done.' : next === 0 ? '. Next: set up.' : `. Next: ${TITLES[next]}.`}</p>
        <div className="bar" aria-hidden="true"><span style={{ width: `${finished * 20}%` }} /></div>
        {next != null && <button type="button" className="small" onClick={() => go(next)}>Go to the next scene</button>}
      </div>
      <Story.Provider value={{ res, record, next, done }}>
      <ol className="plainlist beats">
        <Beat n="0" title="Set up">
          {/* default amounts fit 5 tUSD8; --small fits about 1.4 */}
          <Act label={`Add ${$(A.add)} test money to the account`} why="Puts test money in the vault so the next scenes have something to protect." run={async () => {
            await addMoney(toUnits(A.add))
            return `The account now has ${$(A.add)} more.`
          }} />
          <Act label="Set up guardian" why="Gives the vault the guardian's hash-based key, which a quantum computer can't forge." run={async () => {
            const onChain = await syncGuardianSeed() // another visitor may have used the shared demo seed's next keys
            if (onChain.toLowerCase() === guardianPkHash().toLowerCase()) return 'This guardian key is already the one the account trusts.'
            await setupGuardian()
            return /^0x0+$/.test(onChain) ? 'Guardian set. It works right away.' : 'Guardian change queued: it takes effect after the undo window.'
          }} />
        </Beat>

        <Beat n="1" title="Bank-security scam" story="A caller says to move savings to “Bank Security”. The payment is held, the guardian cancels it, the money stays.">
          <Act label={`Send ${$(A.scam)} to “Bank Security”`} why="A payment to an unknown payee waits instead of leaving." run={async () => said(await pay(bankSecurity, toUnits(A.scam), 'Bank Security (scam)'))} />
          <Act label="Guardian: cancel all & freeze" danger why="One guardian signature cancels every waiting payment and freezes the account." run={cancelAll} />
          <Act label="Owner + guardian: unfreeze" why="Unfreezing needs both keys, so a stolen owner key alone can't undo the freeze." run={async () => { await guardianUnfreeze(); return `Unfrozen. The ${$(A.scam)} never left.` }} />
        </Beat>

        <Beat n="2" title="Pharmacy, instantly" story="A verified, bonded pharmacy is paid at once. No gas, no waiting.">
          <Act label={`Pay Kestrel Pharmacy ${$(A.pharmacy)}`} why="A verified payee with a bond is paid at once, with no gas for you." primary run={async () => said(await pay(need(addrOf('Kestrel Pharmacy'), 'Kestrel Pharmacy'), toUnits(A.pharmacy), 'Kestrel Pharmacy'))} />
        </Beat>

        <Beat n="3" title="Lookalike name" story="An impostor tries to register “Kestre1 Haulage”, then to move the real Kestrel Haulage to a new account without its key.">
          <Act label="Register “Kestre1 Haulage”" why="A name that looks like a registered one is refused on chain." run={async () => {
            const r = await direct('Register “Kestre1 Haulage” (expected refusal)', D.registry, regAbi, 'register', ['Kestre1 Haulage', toUnits(0.5)], { expectRevert: true })
            return `Refused by the registry${r.code ? ` (${r.code})` : ''}. ${r.reason || ''}`
          }} />
          <Act label="Move Kestrel Haulage without its key" why="No one can move a payee to a new address without its key." run={async () => {
            const r = await direct('Rotate Kestrel Haulage without old key (expected refusal)', D.registry, regAbi, 'requestRotation', [thief], { expectRevert: true })
            return `Refused${r.code ? ` (${r.code})` : ''}. Only the old key can ask, and even then it waits.`
          }} />
        </Beat>

        <Beat n="4" title="Q-Day: the owner key is stolen" story="Assume a quantum computer cracked the owner key. The attacker fires 20 payments. One guardian tap stops them all.">
          <button className="small" onClick={() => setShowKey(s => !s)} aria-expanded={showKey}>{showKey ? 'Hide' : 'Show'} the stolen key</button>
          {showKey && <p className="mono secret" aria-label="Owner private key">{ownerKey()}<br />controls {short(ownerAddress())}</p>}
          <Drain />
          <Act label="Guardian: cancel all & freeze" danger why="One guardian signature cancels every waiting payment and freezes the account." run={cancelAll} />
          <Act label="Owner + guardian: unfreeze" why="Unfreezing needs both keys, so a stolen owner key alone can't undo the freeze." run={async () => { await guardianUnfreeze(); return 'Unfrozen. Ready for the next scene.' }} />
        </Beat>

        <Beat n="5" title="Bonded scammer over the bond" story="A scammer posts a small bond. Asking for more than the bond covers means the payment waits.">
          <Act label={`Pay Northgate Supply Co ${$(A.northgate)}`} why="A bond only covers payments up to its size. Above that, the payment waits." run={async () => {
            const to = need(addrOf('Northgate Supply Co'), 'Northgate Supply Co')
            const i = await payeeInfo(to)
            const r = await pay(to, toUnits(A.northgate), 'Northgate Supply Co')
            return `Bond covers ${fmt(i.capacity)}. ${said(r)}`
          }} />
        </Beat>
      </ol>
      </Story.Provider>
      <Summary res={res} finished={finished} />
    </section>
  )
}

async function cancelAll() {
  const r = await guardianCancelAll()
  return `${r.count ?? 'All'} waiting payment(s) cancelled with one quantum-safe signature. Account frozen.`
}

function Beat({ n, title, story, children }) {
  const { next, done } = useContext(Story)
  const state = done(n) ? 'Done' : next === n ? 'Next' : null
  return (
    <li className={`card beat${next === n ? ' beat-next' : ''}`}>
      <p className="beat-n">Scene {n}{state && <>{' '}<span className={`beat-tag ${state === 'Done' ? 'ok' : 'next'}`}>{state}</span></>}</p>
      <h2 id={`scene-${n}`} tabIndex={-1}>{title}</h2>
      {story && <p>{story}</p>}
      <SceneN.Provider value={n}><div className="acts">{children}</div></SceneN.Provider>
    </li>
  )
}

function Act({ label, run, primary, danger, why, outcome = outcomeOf }) {
  const a = useAction()
  const n = useContext(SceneN), { res, record } = useContext(Story)
  const key = `${n}:${label}`, r = res[key]
  const id = useId()
  async function go() {
    const hashes = [] // tx hashes this button sends, from the proof log
    const f = e => e.detail.hash && hashes.push(e.detail.hash)
    addEventListener('hf-proof', f)
    try {
      const text = await a.go(() => run(text => a.setMsg({ text })), text => text)
      record(key, text ? { ok: true, text, tag: outcome(text), hashes, n, label } : { ok: false, hashes, n, label })
    } finally { removeEventListener('hf-proof', f) }
  }
  return <div className="act">
    {why && <p className="act-why" id={id}>{why}</p>}
    <button className={danger ? 'danger' : primary ? 'primary' : 'secondary'} onClick={go} disabled={a.busy} aria-describedby={why ? id : undefined}>{label}</button>
    <Status msg={a.msg} ref={a.ref} />
    {r && !a.busy && <p className="act-out">
      <span className={`badge ${!r.ok ? 'failed' : r.tag === 'Held' ? 'wait' : 'ok'}`}>{r.ok ? r.tag : 'Failed'}</span>
      <Txs hashes={r.hashes} />
    </p>}
  </div>
}

function Txs({ hashes }) {
  if (!hashes.length) return <span className="act-tx">No transaction sent.</span>
  const shown = hashes.slice(0, 3)
  return <span className="act-tx">
    {shown.map(h => txUrl(h)
      ? <a key={h} href={txUrl(h)} target="_blank" rel="noopener noreferrer">tx {short(h)}</a>
      : <span key={h} className="mono">tx {short(h)}</span>)}
    {hashes.length > 3 && <span>and {hashes.length - 3} more in the proof list.</span>}
  </span>
}

// Counts only what this page load actually did; nothing here is a fixed claim.
function Summary({ res, finished }) {
  const ok = Object.values(res).filter(r => r.ok).sort((a, b) => a.n - b.n)
  const count = tag => ok.filter(r => r.tag === tag).length
  const txs = ok.reduce((s, r) => s + r.hashes.length, 0)
  const parts = [['Instant', 'paid instantly'], ['Held', 'held'], ['Refused', 'refused'], ['Cancelled', 'cancel-all taps']]
    .map(([t, w]) => count(t) && `${count(t)} ${w}`).filter(Boolean)
  return (
    <section className="card story-sum" aria-labelledby="h-sum">
      <h2 id="h-sum">What this session proved</h2>
      {!ok.length ? <p>Nothing yet. Results appear here as you press the buttons above.</p> : <>
        <p><strong>{finished} of 5</strong> scenes done. {txs} transaction{txs === 1 ? '' : 's'} on chain{parts.length ? `: ${parts.join(', ')}.` : '.'}</p>
        <ul className="plainlist">
          {ok.map(r => <li key={`${r.n}:${r.label}`}><span className={`badge ${r.tag === 'Held' ? 'wait' : 'ok'}`}>{r.tag}</span> {r.label}. {r.text}</li>)}
        </ul>
      </>}
    </section>
  )
}

function Drain() {
  return <Act label="Attacker: fire 20 payments" why="Even with the owner key, the attacker's payments only wait in the queue." outcome={t => /\b20 are held/.test(t) ? 'Held' : 'Done'} run={async say => {
    const rs = await drain(thief, toUnits(A.drain), 20, i => say(`${i} of 20 sent…`))
    const held = rs.filter(r => r.events.some(e => e.eventName === 'Held')).length
    return `20 sent. ${held} are held and waiting. Not a cent has left.`
  }} />
}
