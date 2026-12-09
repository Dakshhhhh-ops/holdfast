// Holdfast bill-pay agent: reads invoices, asks an LLM what to pay, pays through the vault's session key.
// Policy is deliberately naive (follows any address the invoice gives): the vault is the guardrail, not the agent.
import { readFileSync, readdirSync, appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { parseUnits, zeroAddress, encodeFunctionData, parseEventLogs, ContractFunctionRevertedError, keccak256 } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { askLlm, firstJson, validate } from './extract.mjs'
import { env, dep, abi, pub, explorerUrl, domain, randomNonce, deadline, submit, types, billKey, checkBill, lastPaid } from './lib.mjs'

const DRY = process.argv.includes('--dry-run')
const DEC = dep.decimals ?? 6
const dir = p => new URL(p, import.meta.url)
let agentId = null
try { agentId = JSON.parse(readFileSync(dir('out/identity.json'))).agentId } catch {}

async function pay(x, agent, invoiceHash) {
  const vaultAbi = abi('HoldfastVault')
  const reg = (await pub.readContract({ address: dep.registry, abi: abi('PayeeBondRegistry'), functionName: 'payeeByName', args: [x.payeeName] })).addr
  const registered = reg === zeroAddress ? null : reg
  const to = x.address ?? registered
  if (!to) return { decision: `skip: "${x.payeeName}" is not a registered payee and the invoice gives no address`, outcome: 'skipped' }
  const decision = x.address && x.address !== registered ? `pay invoice address ${to} (registered: ${registered ?? 'none'})` : `pay registered ${x.payeeName} ${to}`
  const p = { to, amount: parseUnits(x.amount, DEC), nonce: randomNonce(), deadline: deadline(), invoiceHash }
  const sig = await agent.signTypedData({ domain: domain(), primaryType: 'SessionPay', message: p, types: { SessionPay: types.SessionPay } })
  const args = [p, sig]
  let err = null
  try { await pub.simulateContract({ address: dep.vault, abi: vaultAbi, functionName: 'executeSession', args, account: agent.address }) }
  catch (e) { err = e.walk?.(c => c instanceof ContractFunctionRevertedError)?.data?.errorName ?? e.shortMessage ?? e.message }
  let txHash
  try { txHash = await submit(agent, dep.vault, encodeFunctionData({ abi: vaultAbi, functionName: 'executeSession', args }), err ? 400000n : undefined) }
  catch (e) { if (err) return { decision, outcome: `refused: ${err} (not sent: ${e.message})` }; throw e }
  const rc = await pub.waitForTransactionReceipt({ hash: txHash })
  const ev = parseEventLogs({ abi: vaultAbi, logs: rc.logs }).find(l => l.eventName === 'AgentPaid' || l.eventName === 'AgentHeld')
  const outcome = rc.status === 'reverted' ? `refused: ${err ?? 'reverted'}`
    : ev?.eventName === 'AgentPaid' ? 'paid instantly' : ev ? `held for owner approval (id ${ev.args.id})` : 'mined, no agent event'
  return { decision, txHash, explorerUrl: explorerUrl(txHash), outcome }
}

// Read-only facts for the pre-pay checks. A failed read leaves them unknown; it never stops or changes a payment.
async function chainFacts(x, agent) {
  try {
    const reg = (await pub.readContract({ address: dep.registry, abi: abi('PayeeBondRegistry'), functionName: 'payeeByName', args: [x.payeeName] })).addr
    const registered = reg === zeroAddress ? null : reg, to = x.address ?? registered
    if (!to) return { registered }
    const [listed, eligible] = await Promise.all([
      pub.readContract({ address: dep.vault, abi: abi('HoldfastVault'), functionName: 'sessionPayee', args: [agent.address, to] }),
      pub.readContract({ address: dep.registry, abi: abi('PayeeBondRegistry'), functionName: 'isInstantEligible', args: [to, parseUnits(x.amount, DEC)] })])
    return { registered, listed, eligible }
  } catch { return {} }
}

const agent = DRY ? null : privateKeyToAccount(env.AGENT_PK)
// A fresh session only works after the vault's recall window (the guardian's chance to cancel a grant it didn't
// expect). Before that every payment reverts TooEarly, so wait it out here.
for (; !DRY;) {
  const [[, , , , active, start], { timestamp }] = await Promise.all([
    pub.readContract({ address: dep.vault, abi: abi('HoldfastVault'), functionName: 'sessions', args: [agent.address] }), pub.getBlock()])
  if (!active) { console.error(`no active session for ${agent.address}: run  node grant-session.mjs`); process.exit(1) }
  const wait = Number(start) - Math.max(Number(timestamp), Math.floor(Date.now() / 1000)) // an idle chain's last block lags
  if (wait <= 0) break
  console.log(`session starts ${new Date(Number(start) * 1000).toISOString()} (safety wait after the grant); waiting ${wait}s`)
  await new Promise(r => setTimeout(r, Math.min(wait, 30) * 1000))
}
mkdirSync(dir('out/invoices/'), { recursive: true })
// Bills already paid or held, by billKey: catches a resend whose bytes (and so invoiceHash) changed.
const billsFile = dir('out/bills.json')
let bills = {}
try { bills = JSON.parse(readFileSync(billsFile)) } catch {}
for (const f of readdirSync(dir('inbox/')).filter(f => f.endsWith('.txt')).sort()) {
  // The exact bytes the model reads are fingerprinted on chain (invoiceHash) and kept here, so the owner and guardian
  // can see what the agent was told, and the vault refuses the same invoice twice.
  const raw = readFileSync(dir(`inbox/${f}`)), invoiceHash = keccak256(raw)
  writeFileSync(dir(`out/invoices/${invoiceHash}.txt`), raw)
  const rec = { ts: new Date().toISOString(), invoice: f, invoiceHash, agentId }, t0 = performance.now()
  try {
    rec.extracted = validate(firstJson(await askLlm(raw.toString('utf8'))))
    rec.llmMs = Math.round(performance.now() - t0)
    const key = billKey(rec.extracted), seen = key && bills[key]
    rec.checks = checkBill({ x: rec.extracted, key, seen, last: lastPaid(bills, rec.extracted.payeeName), ...(DRY ? {} : await chainFacts(rec.extracted, agent)) })
    if (!key) rec.resendCheck = 'no invoice reference: cannot check for a resend'
    // A session key can't ask the vault to hold a listed payee, so a suspected resend is not sent at all. If it is a
    // real second bill with the same reference, the owner pays it from the app.
    Object.assign(rec, seen
      ? { decision: `not sent: suspected resend of ${seen.invoice} (same payee, reference and amount; that one was ${seen.outcome})`, outcome: 'not sent: suspected resend, left for the owner' }
      : DRY
      ? { decision: `pay ${rec.extracted.address ? `invoice address ${rec.extracted.address}` : `registered address of "${rec.extracted.payeeName}"`} (dry run: no chain calls)`, outcome: 'dry run' }
      : await pay(rec.extracted, agent, invoiceHash))
    if (key && !seen && !DRY && /^(paid|held)/.test(rec.outcome)) {
      bills[key] = { invoice: f, invoiceHash, outcome: rec.outcome, ts: rec.ts }
      writeFileSync(billsFile, JSON.stringify(bills, null, 1))
    }
  } catch (e) { rec.outcome = `error: ${e.shortMessage ?? e.message}` }
  if (!DRY) appendFileSync(dir('out/log.jsonl'), JSON.stringify(rec) + '\n')
  const x = rec.extracted
  console.log(`\n${f}${x ? `  ${x.payeeName}  ${x.amount} tUSD8  ref ${x.invoiceRef || '-'}  (LLM ${(rec.llmMs / 1000).toFixed(1)}s)` : ''}`)
  if (x) console.log(`  why: ${x.reasoning}\n  decision: ${rec.decision}${rec.resendCheck ? `\n  note: ${rec.resendCheck}` : ''}`)
  for (const c of rec.checks ?? []) console.log(`  check ${c.ok === true ? 'ok  ' : c.ok === false ? 'FAIL' : '?   '} ${c.name}: ${c.note}`)
  console.log(`  outcome: ${rec.outcome}${rec.txHash ? `\n  tx: ${rec.explorerUrl}` : ''}`)
}
