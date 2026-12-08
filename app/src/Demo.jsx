import { useState } from 'react'
import {
  D, knownPayees, pay, drain, guardianCancelAll, guardianUnfreeze, direct, bankSecurity, thief,
  regAbi, toUnits, fmt, short, why, ownerKey, ownerAddress, payeeInfo, addMoney, setupGuardian, readVault, guardianPkHash,
} from './lib'
import { NotConnected, Status } from './parts'

const addrOf = name => knownPayees.find(p => p.name === name)?.address
const need = (a, what) => { if (!a) throw new Error(`Add ${what} to deployments.json`); return a }
const said = r => r.kind === 'instant' ? 'Paid instantly.' : 'Held: it waits so it can be undone.'

export default function Demo() {
  const [showKey, setShowKey] = useState(false)
  return (
    <section aria-labelledby="h-d">
      <h1 id="h-d">Demo</h1>
      <p className="lede">Five short scenes. Every button sends a real transaction; the proof strip below lists each one.</p>
      <NotConnected />
      <ol className="plainlist beats">
        <Beat n="0" title="Set up">
          {/* amounts fit the real faucet budget: 5 tUSD8 total */}
          <Act label="Add $1.00 test money to the account" run={async () => {
            await addMoney(toUnits(1))
            return 'The account now has $1.00 more.'
          }} />
          <Act label="Set up guardian" run={async () => {
            const onChain = await readVault('guardianPkHash')
            if (onChain.toLowerCase() === guardianPkHash().toLowerCase()) return 'This guardian key is already the one the account trusts.'
            await setupGuardian()
            return /^0x0+$/.test(onChain) ? 'Guardian set. It works right away.' : 'Guardian change queued: it takes effect after the undo window.'
          }} />
        </Beat>

        <Beat n="1" title="Bank-security scam" story="A caller says to move savings to “Bank Security”. The payment is held, the guardian cancels it, the money stays.">
          <Act label="Send $1.00 to “Bank Security”" run={async () => said(await pay(bankSecurity, toUnits(1), 'Bank Security (scam)'))} />
          <Act label="Guardian: cancel all & freeze" danger run={cancelAll} />
          <Act label="Owner + guardian: unfreeze" run={async () => { await guardianUnfreeze(); return 'Unfrozen. The $1.00 never left.' }} />
        </Beat>

        <Beat n="2" title="Pharmacy, instantly" story="A verified, bonded pharmacy is paid at once. No gas, no waiting.">
          <Act label="Pay Kestrel Pharmacy $0.18" primary run={async () => said(await pay(need(addrOf('Kestrel Pharmacy'), 'Kestrel Pharmacy'), toUnits(0.18), 'Kestrel Pharmacy'))} />
        </Beat>

        <Beat n="3" title="Lookalike name" story="An impostor tries to register “Kestre1 Haulage”, then to move the real Kestrel Haulage to a new account without its key.">
          <Act label="Register “Kestre1 Haulage”" run={async () => {
            const r = await direct('Register “Kestre1 Haulage” (expected refusal)', D.registry, regAbi, 'register', ['Kestre1 Haulage', toUnits(0.5)], { expectRevert: true })
            return `Refused by the registry${r.reason ? `: ${r.reason}` : ''}.`
          }} />
          <Act label="Move Kestrel Haulage without its key" run={async () => {
            const r = await direct('Rotate Kestrel Haulage without old key (expected refusal)', D.registry, regAbi, 'requestRotation', [thief], { expectRevert: true })
            return `Refused${r.reason ? `: ${r.reason}` : ''}. Only the old key can ask, and even then it waits.`
          }} />
        </Beat>

        <Beat n="4" title="Q-Day: the owner key is stolen" story="Assume a quantum computer cracked the owner key. The attacker fires 20 payments. One guardian tap stops them all.">
          <button className="small" onClick={() => setShowKey(s => !s)} aria-expanded={showKey}>{showKey ? 'Hide' : 'Show'} the stolen key</button>
          {showKey && <p className="mono secret" aria-label="Owner private key">{ownerKey()}<br />controls {short(ownerAddress())}</p>}
          <Drain />
          <Act label="Guardian: cancel all & freeze" danger run={cancelAll} />
          <Act label="Owner + guardian: unfreeze" run={async () => { await guardianUnfreeze(); return 'Unfrozen. Ready for the next scene.' }} />
        </Beat>

        <Beat n="5" title="Bonded scammer over the bond" story="A scammer posts a small bond. Asking for more than the bond covers means the payment waits.">
          <Act label="Pay Northgate Supply Co $0.50" run={async () => {
            const to = need(addrOf('Northgate Supply Co'), 'Northgate Supply Co')
            const i = await payeeInfo(to)
            const r = await pay(to, toUnits(0.5), 'Northgate Supply Co')
            return `Bond covers ${fmt(i.capacity)}. ${said(r)}`
          }} />
        </Beat>
      </ol>
    </section>
  )
}

async function cancelAll() {
  const r = await guardianCancelAll()
  return `${r.count ?? 'All'} waiting payment(s) cancelled with one quantum-safe signature. Account frozen.`
}

function Beat({ n, title, story, children }) {
  return (
    <li className="card beat">
      <p className="beat-n">Scene {n}</p>
      <h2>{title}</h2>
      {story && <p>{story}</p>}
      <div className="acts">{children}</div>
    </li>
  )
}

function Act({ label, run, primary, danger }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  async function go() {
    setBusy(true); setMsg({ text: 'Working…' })
    try { setMsg({ tone: 'ok', text: await run(text => setMsg({ text })) }) } catch (x) { setMsg({ tone: 'bad', text: why(x) }) } finally { setBusy(false) }
  }
  return <div>
    <button className={danger ? 'danger' : primary ? 'primary' : 'secondary'} onClick={go} disabled={busy}>{label}</button>
    <Status msg={msg} />
  </div>
}

function Drain() {
  return <Act label="Attacker: fire 20 payments" run={async say => {
    const rs = await drain(thief, toUnits(0.1), 20, i => say(`${i} of 20 sent…`))
    const held = rs.filter(r => r.events.some(e => e.eventName === 'Held')).length
    return `20 sent. ${held} are held and waiting. Not a cent has left.`
  }} />
}
