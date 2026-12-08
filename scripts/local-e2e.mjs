// Whole local run: anvil (shanghai) -> Deploy + Seed with the mock token -> relayer -> app (vite --mode anvil)
// -> Playwright clicks every demo beat plus undo, guardian cancel-all, approve unfreeze and rescue, and the assistant
// (agent session) flow: grant, instant pay, injected address held for approval, cancel, revoke. The assistant's
// payments are signed here with its session key and sent through the relayer, as agent/ would (no LLM).
// Each step must add proof-strip entries with a tx hash. Screenshots (390x844): app/screens/e2e-*.png.
// Uses fresh throwaway keys every run (never the root .env ones): beat 4 shows the owner key in a screenshot.
// Run from the repo root: node scripts/local-e2e.mjs        (needs Foundry, app/node_modules, relayer/node_modules)
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = fileURLToPath(new URL('../', import.meta.url))
const req = createRequire(join(root, 'app/package.json'))
const { privateKeyToAddress, generatePrivateKey, privateKeyToAccount } = req('viem/accounts')
const { chromium } = req('playwright')

const exe = n => {
  const p = join(homedir(), '.foundry', 'bin', n + (process.platform === 'win32' ? '.exe' : ''))
  try { readFileSync(p); return p } catch { return n }
}
const RPC = 'http://127.0.0.1:8545', RELAYER = 'http://127.0.0.1:8787', APP = 'http://127.0.0.1:5174'

const K = Object.fromEntries(['DEPLOYER_PK', 'RELAYER_PK', 'OWNER_PK', 'PHARMACY_PK', 'HAULAGE_PK', 'NORTHGATE_PK', 'GUARDIAN_SEED', 'AGENT_PK'].map(k => [k, generatePrivateKey()]))
const procs = []
let browser
const start = (cmd, args, opts) => { const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts }); procs.push(p); return p }
const stop = () => procs.forEach(p => { try { p.kill() } catch {} })
process.on('exit', stop)
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(fn, what, ms = 60_000) {
  for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(300)) { try { if (await fn()) return } catch {} }
  throw new Error(`timed out waiting for ${what}`)
}
const rpc = (method, params = []) => fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }).then(r => r.json())

try {
  // 1. chain: Aevum is Shanghai, so the local chain is too
  start(exe('anvil'), ['--port', '8545', '--hardfork', 'shanghai', '--silent'])
  await waitFor(async () => (await rpc('eth_chainId')).result, 'anvil')
  for (const k of ['DEPLOYER_PK', 'RELAYER_PK']) await rpc('anvil_setBalance', [privateKeyToAddress(K[k]), '0x56BC75E2D63100000']) // 100 ETH

  // 2. deploy + seed with the mock token (TUSD8 = 0x0)
  const fenv = { ...process.env, ...K, TUSD8: '0x0000000000000000000000000000000000000000', DEPLOYMENTS_FILE: './deployments.anvil.json' }
  for (const s of ['script/Deploy.s.sol:Deploy', 'script/Seed.s.sol:Seed']) {
    execFileSync(exe('forge'), ['script', s, '--rpc-url', RPC, '--broadcast'], { cwd: join(root, 'contracts'), env: fenv, stdio: ['ignore', 'ignore', 'inherit'] })
  }
  execFileSync(process.execPath, [join(root, 'scripts/deployments.mjs'), 'contracts/deployments.anvil.json', 'app/src/deployments.anvil.json'],
    { env: { ...process.env, RPC_URL: RPC, EXPLORER_URL: '', AGENT_ADDRESS: privateKeyToAddress(K.AGENT_PK) }, stdio: 'inherit' })
  const D = JSON.parse(readFileSync(join(root, 'app/src/deployments.anvil.json')))

  // 3. relayer. 60/min: this script clicks faster than a person presenting (a live demo stays under the default 30)
  start(process.execPath, ['server.js'], { cwd: join(root, 'relayer'), env: { ...process.env, RELAYER_PK: K.RELAYER_PK, RPC_URL: RPC, CHAIN_ID: '31337', REGISTRY_ADDRESS: D.registry, EXPLORER_URL: '', RATE_PER_MIN: '60', PORT: '8787' } })
  await waitFor(async () => (await fetch(`${RELAYER}/health`)).ok, 'relayer')

  // 4. app
  start(process.execPath, [join(root, 'app/node_modules/vite/bin/vite.js'), '--mode', 'anvil', '--port', '5174', '--strictPort', '--host', '127.0.0.1'],
    { cwd: join(root, 'app'), env: { ...process.env, VITE_RELAYER_URL: RELAYER, VITE_DEMO_OWNER_PK: K.OWNER_PK, VITE_DEMO_GUARDIAN_SEED: K.GUARDIAN_SEED } })
  await waitFor(async () => (await fetch(APP)).ok, 'vite')

  // 5. click through
  browser = await chromium.launch()
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const shots = join(root, 'app/screens')
  mkdirSync(shots, { recursive: true })
  const proofKey = `hf2:31337:${D.vault.toLowerCase()}:proof`
  const log = () => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), proofKey)
  const results = []

  // Runs one user step, then requires `n` new proof entries, all with a hash and the expected status.
  async function step(name, shot, n, act, expect = 'confirmed') {
    const before = (await log()).length
    await act()
    await waitFor(async () => (await log()).length >= before + n, `${name}: ${n} proof entries`, 120_000)
    const fresh = (await log()).slice(0, (await log()).length - before).reverse()
    const bad = fresh.filter(e => !e.hash || e.status !== expect)
    results.push({ step: name, ok: !bad.length, txs: fresh.map(e => ({ label: e.label, hash: e.hash, status: e.status, note: e.note })) })
    await sleep(400) // let the result text render
    await page.screenshot({ path: join(shots, `e2e-${shot}.png`) })
    console.log(`${bad.length ? 'FAIL' : 'ok  '} ${name}`)
    for (const e of fresh) console.log(`       ${e.status.padEnd(9)} ${e.hash || '(no hash)'}  ${e.label}${e.note ? ` [${e.note}]` : ''}`)
    if (bad.length) throw new Error(`${name}: expected ${expect}`)
  }
  const scene = n => page.locator('li.beat', { hasText: `Scene ${n}` })
  // Clicks a demo button, waits for it to finish, and checks the result text says what the beat promises.
  async function act(n, label, want) {
    const card = scene(n), btn = card.getByRole('button', { name: label, exact: true })
    await btn.scrollIntoViewIfNeeded()
    await btn.click()
    await waitFor(async () => await btn.isEnabled(), `${label} to finish`, 120_000)
    const status = await btn.locator('xpath=following-sibling::p[1]')
    const text = await status.textContent()
    if (await status.evaluate(e => e.classList.contains('bad')) || (want && !want.test(text))) throw new Error(`${label}: ${text}`)
    await status.scrollIntoViewIfNeeded()
  }

  await page.goto(`${APP}/#demo`)
  await page.getByRole('heading', { name: 'Demo' }).waitFor()
  await step('Scene 0: add $1.00 test money (mint mock, approve, deposit)', '0-add-money', 3, () => act(0, 'Add $1.00 test money to the account'))
  await step('Scene 0: set up guardian (owner-signed updateSettings via relayer)', '0-guardian-setup', 1, () => act(0, 'Set up guardian'))
  await step('Beat 1a: $1.00 to "Bank Security" is held', '1a-scam-held', 1, () => act(1, 'Send $1.00 to “Bank Security”', /^Held/))
  await step('Beat 1b: guardian cancels all & freezes', '1b-guardian-cancel', 1, () => act(1, 'Guardian: cancel all & freeze', /^1 waiting/))
  await step('Beat 1c: owner + guardian unfreeze', '1c-unfreeze', 1, () => act(1, 'Owner + guardian: unfreeze'))
  await step('Beat 2: $0.18 to Kestrel Pharmacy, instant and gasless', '2-pharmacy-instant', 1, () => act(2, 'Pay Kestrel Pharmacy $0.18', /^Paid instantly/))
  await step('Beat 3a: "Kestre1 Haulage" registration refused on chain', '3a-lookalike-refused', 1, () => act(3, 'Register “Kestre1 Haulage”', /NameTaken/), 'reverted')
  await step('Beat 3b: rotation without the old key refused on chain', '3b-rotation-refused', 1, () => act(3, 'Move Kestrel Haulage without its key', /NotPayee/), 'reverted')
  await scene(4).getByRole('button', { name: /Show the stolen key/ }).click()
  await step('Beat 4a: Q-Day, attacker fires 20 payments, all held', '4a-qday-drain', 20, () => act(4, 'Attacker: fire 20 payments', /20 are held/))
  await step('Beat 4b: one guardian tap cancels all 20 and freezes', '4b-guardian-cancel', 1, () => act(4, 'Guardian: cancel all & freeze', /^20 waiting/))
  await step('Beat 4c: owner + guardian unfreeze', '4c-unfreeze', 1, () => act(4, 'Owner + guardian: unfreeze'))
  await step('Beat 5: $0.50 to bonded Northgate (bond 0.20) is held', '5-bonded-scammer-held', 1, () => act(5, 'Pay Northgate Supply Co $0.50', /Bond covers \$0\.20\. Held/))

  // owner screen: undo the held Northgate payment
  await page.goto(`${APP}/#owner`)
  await step('Undo: owner recalls the held Northgate payment', '6-undo', 1, async () => {
    await page.getByRole('button', { name: 'Undo', exact: true }).first().click()
  })
  // assistant (agent session key): grant on the Owner screen, payments signed by the session key via the relayer
  const { createPublicClient, http, encodeFunctionData, parseEventLogs } = req('viem')
  const pub = createPublicClient({ transport: http(RPC) })
  const vaultAbi = JSON.parse(readFileSync(join(root, 'app/src/abi/HoldfastVault.json')))
  const agent = privateKeyToAccount(K.AGENT_PK)
  const sessionPay = async (to, amount) => {
    const p = { to, amount, nonce: BigInt(Date.now()), deadline: BigInt(Math.floor(Date.now() / 1000) + 3600) }
    const sig = await agent.signTypedData({ domain: { name: 'Holdfast', version: '1', chainId: 31337, verifyingContract: D.vault }, primaryType: 'SessionPay', message: p,
      types: { SessionPay: [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] } })
    return [p, sig]
  }
  // One assistant payment through the relayer; requires the named vault event, then screenshots the Owner screen.
  async function agentStep(name, shot, to, amount, want, waitText) {
    const r = await fetch(`${RELAYER}/execute`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ to: D.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: 'executeSession', args: await sessionPay(to, amount) }) }) })
    const { hash, error } = await r.json()
    const rc = hash && await pub.waitForTransactionReceipt({ hash })
    const ev = rc ? parseEventLogs({ abi: vaultAbi, logs: rc.logs }).find(l => l.eventName === want) : null
    results.push({ step: name, ok: !!ev, txs: [{ label: `executeSession (${want})`, hash, status: rc?.status, note: error }] })
    console.log(`${ev ? 'ok  ' : 'FAIL'} ${name}
       ${rc?.status || error}  ${hash || ''}`)
    if (!ev) throw new Error(`${name}: no ${want} event`)
    if (waitText) { const t = page.getByText(waitText).first(); await t.waitFor({ timeout: 20_000 }); await t.scrollIntoViewIfNeeded() }
    await sleep(400)
    await page.screenshot({ path: join(shots, `e2e-${shot}.png`) })
    return ev
  }
  await step('Assistant a: owner grants a $1.00 session (grantSession via relayer)', 'agent-1-grant', 1, async () => {
    await page.getByRole('button', { name: 'Let my assistant pay bills' }).click()
    await page.getByText('left to spend').waitFor({ timeout: 30_000 })
  })
  await agentStep('Assistant b: pays Kestrel Pharmacy $0.18 instantly (AgentPaid)', 'agent-2-pharmacy-instant', D.payees[0].address, 180_000n, 'AgentPaid', '$0.82 left to spend')
  const injected = privateKeyToAddress('0x' + '66'.repeat(32))
  await agentStep('Assistant c: prompt-injected address $0.30 is held for approval (AgentHeld)', 'agent-3-injected-held', injected, 300_000n, 'AgentHeld', 'Your assistant wants to pay an unverified payee.')
  await step('Assistant d: owner cancels the held assistant payment (recall)', 'agent-4-owner-cancel', 1, async () => {
    await page.getByRole('alert').getByRole('button', { name: 'Cancel', exact: true }).click()
  })
  await step('Assistant e: owner stops the assistant (revokeSession)', 'agent-5-revoke', 1, async () => {
    await page.getByRole('button', { name: 'Stop my assistant' }).click()
    await page.getByRole('button', { name: 'Let my assistant pay bills' }).waitFor({ timeout: 30_000 })
  })
  const refused = await pub.simulateContract({ address: D.vault, abi: vaultAbi, functionName: 'executeSession', args: await sessionPay(D.payees[0].address, 1n) })
    .then(() => null, e => e.cause?.data?.errorName || e.shortMessage)
  console.log(`${refused === 'NoSession' ? 'ok  ' : 'FAIL'} Assistant f: after revoke the session key is refused (${refused})`)
  if (refused !== 'NoSession') throw new Error('revoked session still accepted')
  results.push({ step: 'Assistant f: revoked session refused', ok: true, txs: [] })
  // Seed registered each payee in the (mock) ERC-8004 registry and linked it: the Registry screen shows the tag
  await page.goto(`${APP}/#registry`)
  await page.getByText('ERC-8004 verified').first().waitFor({ timeout: 20_000 })
  await page.screenshot({ path: join(shots, 'e2e-agent-6-registry-erc8004.png') })
  console.log('ok   Registry: payees show ERC-8004 verified + agentId')
  results.push({ step: 'Registry: ERC-8004 links shown', ok: true, txs: [] })
  await page.goto(`${APP}/#owner`)

  // owner pays a stranger: result card with countdown + big Undo
  await step('Owner pays a stranger $0.30: held with undo countdown', '7-owner-pay-held', 1, async () => {
    await page.getByRole('button', { name: 'Pay someone' }).click()
    await page.getByLabel('Someone else').check()
    await page.getByLabel('Their account number').fill(privateKeyToAddress('0x' + '42'.repeat(32)))
    await page.getByLabel('How much?').fill('0.30')
    await page.getByRole('button', { name: /^Send/ }).click()
    await page.getByText("This payee isn't verified. You can undo until").waitFor({ timeout: 60_000 })
  })
  // guardian screen: cancel all, then approve unfreeze
  await page.goto(`${APP}/#guardian`)
  await page.getByText('$0.30').first().waitFor({ timeout: 20_000 })
  await step('Guardian screen: cancel all & freeze', '8-guardian-screen-cancel', 1, () => page.getByRole('button', { name: 'Cancel all & freeze' }).click())
  await page.getByRole('button', { name: 'Approve unfreeze' }).waitFor({ timeout: 20_000 })
  await step('Guardian screen: approve unfreeze', '9-guardian-approve-unfreeze', 1, () => page.getByRole('button', { name: 'Approve unfreeze' }).click())
  // owner screen: rescue everything to the recovery address
  await page.goto(`${APP}/#owner`)
  await step('Rescue: everything to the recovery address', '10-rescue', 1, async () => {
    await page.getByText('Emergency: move all my money to safety').click()
    await page.getByRole('button', { name: 'Send everything to my recovery address' }).click()
    await page.getByRole('button', { name: 'Yes, send everything now' }).click()
  })

  // on-chain end state
  const erc = [{ type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] }]
  const vaultLeft = await pub.readContract({ address: D.tUSD8, abi: erc, functionName: 'balanceOf', args: [D.vault] })
  const recovered = await pub.readContract({ address: D.tUSD8, abi: erc, functionName: 'balanceOf', args: [D.recoveryAddress] })
  console.log(`vault balance after rescue: ${vaultLeft}, recovery address holds: ${recovered}`)
  if (vaultLeft !== 0n) throw new Error('rescue left money in the vault')
  if (errors.length) console.log('page errors:', errors)
  writeFileSync(join(shots, 'e2e-results.json'), JSON.stringify({ chainId: 31337, deployments: D, results }, null, 2) + '\n')
  console.log(`\nall ${results.length} steps passed; screenshots in app/screens/e2e-*.png, hashes in app/screens/e2e-results.json`)
} catch (e) {
  console.error('\nE2E FAILED:', e.message)
  process.exitCode = 1
} finally {
  await browser?.close() // an open browser would keep node alive after a failure
  stop()
}
