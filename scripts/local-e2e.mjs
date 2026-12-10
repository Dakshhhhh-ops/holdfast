// Whole local run: anvil (shanghai) -> Deploy + Seed with the mock token -> relayer -> app (vite --mode anvil)
// -> Playwright clicks every demo beat plus undo, guardian cancel-all, approve unfreeze (one browser, then from the owner's signed link) and rescue, and the assistant
// (agent session) flow: grant (with its instant payee list), safety wait, instant pay, the same invoice twice refused, a
// fooled redirect to a bonded payee outside the list held (guardian alert + owner card show the fingerprinted invoice
// text), injected address held, cancel, approve + release, revoke, and the
// stolen-owner-key attack (grant + pay in one block is refused TooEarly; the guardian is alerted), and owner-key
// recovery (recovery code shown once, then code + guardian move the vault to a new owner key). The assistant's
// payments are signed here with its session key and sent through the relayer, as agent/ would (no LLM); the invoice
// text goes to agent/out/invoices/<invoiceHash>.txt as agent/index.mjs writes it.
// Each step must add proof-strip entries with a tx hash. Screenshots (390x844): app/screens/e2e-*.png.
// Accessibility: the first-visit intro (Next, Escape, remembered), axe on every tab and on the key states at 390 and
// 1280 px (any serious or critical violation fails the run), a keyboard-only pay -> held -> Undo, no horizontal scroll
// at 320/390/1280 px and at 200% zoom, no focused control under the sticky proof bar, and no motion under reduced motion.
// Uses fresh throwaway keys every run (never the root .env ones): beat 4 shows the owner key in a screenshot.
// Run from the repo root: node scripts/local-e2e.mjs        (needs Foundry, app/node_modules, relayer/node_modules)
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = fileURLToPath(new URL('../', import.meta.url))
const req = createRequire(join(root, 'app/package.json'))
const { privateKeyToAddress, generatePrivateKey, privateKeyToAccount } = req('viem/accounts')
const { chromium } = req('playwright')
const { keccak256, encodeAbiParameters } = req('viem')
const { AxeBuilder } = req('@axe-core/playwright')

const exe = n => {
  const p = join(homedir(), '.foundry', 'bin', n + (process.platform === 'win32' ? '.exe' : ''))
  try { readFileSync(p); return p } catch { return n }
}
const darkShots = join(tmpdir(), 'holdfast-dark'); mkdirSync(darkShots, { recursive: true })
const RPC = 'http://127.0.0.1:8545', RELAYER = 'http://127.0.0.1:8787', APP = 'http://127.0.0.1:5174'

const K = Object.fromEntries(['DEPLOYER_PK', 'RELAYER_PK', 'OWNER_PK', 'PHARMACY_PK', 'HAULAGE_PK', 'NORTHGATE_PK', 'GUARDIAN_SEED', 'OWNER_RECOVERY_SEED', 'AGENT_PK'].map(k => [k, generatePrivateKey()]))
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
// Fast-forward the chain past the vault's recall window (sessions start, approved payments can be released).
const skipWindow = async sec => { await rpc('evm_increaseTime', [sec + 1]); await rpc('evm_mine'); await sleep(4000) } // the app re-reads the chain clock every 3 s

try {
  // 1. chain: Aevum is Shanghai, so the local chain is too
  start(exe('anvil'), ['--port', '8545', '--hardfork', 'shanghai', '--silent'])
  await waitFor(async () => (await rpc('eth_chainId')).result, 'anvil')
  for (const k of ['DEPLOYER_PK', 'RELAYER_PK']) await rpc('anvil_setBalance', [privateKeyToAddress(K[k]), '0x56BC75E2D63100000']) // 100 ETH

  // 2. deploy + seed with the mock token (TUSD8 = 0x0)
  const fenv = { ...process.env, ...K, TUSD8: '0x0000000000000000000000000000000000000000', DEPLOYMENTS_FILE: './deployments.anvil.json',
    OWNER_RECOVERY_HASH: keccak256(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [K.OWNER_RECOVERY_SEED, 0n]))) }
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
    { cwd: join(root, 'app'), env: { ...process.env, VITE_RELAYER_URL: RELAYER, VITE_DEMO_OWNER_PK: K.OWNER_PK, VITE_DEMO_GUARDIAN_SEED: K.GUARDIAN_SEED, VITE_DEMO_OWNER_RECOVERY_SEED: K.OWNER_RECOVERY_SEED } })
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
  const a11yFails = []
  const TABS = ['owner', 'guardian', 'registry', 'demo']

  // axe on what is on screen now; serious/critical violations fail the run at the end
  async function axe(p, what) {
    const { violations } = await new AxeBuilder({ page: p }).analyze()
    const bad = violations.filter(v => v.impact === 'serious' || v.impact === 'critical')
    const at = `${what} @${p.viewportSize().width}px`
    console.log(`${bad.length ? 'FAIL' : 'ok  '} axe ${at}: ${violations.map(v => `${v.id} (${v.impact}, ${v.nodes.length})`).join(', ') || 'no violations'}`)
    for (const v of bad) for (const n of v.nodes) console.log(`       ${v.id}: ${n.target.join(' ')} | ${n.failureSummary.replace(/\s+/g, ' ')}`)
    if (bad.length) a11yFails.push(`axe ${at}: ${bad.map(v => v.id).join(', ')}`)
  }
  async function noSideScroll(p, what) {
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    if (over > 0) { console.log(`FAIL ${what} @${p.viewportSize().width}px scrolls sideways by ${over}px`); a11yFails.push(`${what}: sideways scroll`) }
  }
  // axe + sideways-scroll at phone and desktop width, then back to the phone size the screenshots use
  async function checkState(what) {
    const fails0 = a11yFails.length
    for (const [width, height] of [[390, 844], [1280, 900]]) {
      await page.setViewportSize({ width, height }); await sleep(500)
      await axe(page, what); await noSideScroll(page, what)
    }
    await page.setViewportSize({ width: 390, height: 844 }); await sleep(300)
    results.push({ step: `Accessibility: ${what} (axe + no sideways scroll at 390 and 1280 px)`, ok: a11yFails.length === fails0, txs: [] })
  }
  // Is the focused control (partly) behind the sticky proof bar?
  const underProof = p => p.evaluate(() => {
    const el = document.activeElement, bar = document.querySelector('.proof')
    if (!el || el === document.body || !bar || bar.contains(el) || el.contains(bar) || getComputedStyle(bar).position !== 'sticky') return false
    const a = el.getBoundingClientRect(), b = bar.getBoundingClientRect()
    return a.bottom > b.top + 1 && a.top < b.bottom
  })
  const focusName = p => p.evaluate(() => { const e = document.activeElement; return (e.labels?.[0] || e).textContent.trim().slice(0, 80) })
  // Tab until the focused control's text (or its label's) matches; fails if a focused control is behind the proof bar
  async function tabTo(p, re, max = 60) {
    for (let i = 0; i < max; i++) {
      await p.keyboard.press('Tab')
      if (await underProof(p)) throw new Error(`keyboard: "${await focusName(p)}" is focused behind the proof bar`)
      if (re.test(await focusName(p))) return
    }
    throw new Error(`keyboard: never reached ${re}`)
  }
  // Every tab at every size, in fresh contexts (intro already seen) with reduced motion on
  async function layoutChecks() {
    for (const [width, height] of [[320, 640], [390, 844], [640, 400], [1280, 900]]) {
      const fails0 = a11yFails.length
      const zoom = width === 640 ? ' (200% zoom of 1280)' : ''
      const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' })
      await ctx.addInitScript(() => localStorage.setItem('holdfast:introSeen', '1'))
      const p = await ctx.newPage()
      for (const tab of TABS) {
        await p.goto(`${APP}/#${tab}`)
        await p.locator('h1').first().waitFor(); await sleep(1500) // first chain reads land
        await noSideScroll(p, `tab ${tab}${zoom}`)
        if (width === 390 || width === 1280) await axe(p, `tab ${tab}`)
        if (width === 1280 || width === 320) await p.screenshot({ path: join(darkShots, `light-${tab}-${width}.png`), fullPage: true })
        const moving = await p.evaluate(() => [...document.querySelectorAll('*')].filter(e => { const c = getComputedStyle(e)
          return c.animationName !== 'none' || c.transitionDuration.split(',').some(d => parseFloat(d) > 0) }).map(e => e.tagName + '.' + e.className))
        if (moving.length) { console.log(`FAIL reduced motion, tab ${tab}: ${moving.join(' ')}`); a11yFails.push(`reduced motion: ${tab}`) }
        // Tab through the whole screen: no focused control may sit behind the sticky proof bar
        let hidden = []
        await p.locator('body').focus()
        for (let i = 0; i < 80; i++) {
          await p.keyboard.press('Tab')
          if (await underProof(p)) hidden.push(await focusName(p))
        }
        if (hidden.length) { console.log(`FAIL tab ${tab} @${width}px: focused behind the proof bar: ${hidden.join(' | ')}`); a11yFails.push(`proof bar covers focus: ${tab} @${width}`) }
      }
      await ctx.close()
      const dark = width === 390 || width === 1280
      if (dark) { // the same tabs in dark mode: axe contrast and no sideways scroll; screenshots go to the OS temp dir for review
        const dctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce', colorScheme: 'dark' })
        await dctx.addInitScript(() => localStorage.setItem('holdfast:introSeen', '1'))
        const dp = await dctx.newPage()
        for (const tab of [...TABS, 'live']) {
          await dp.goto(`${APP}/#${tab}`)
          await dp.locator('h1').first().waitFor(); await sleep(1500)
          await noSideScroll(dp, `dark tab ${tab}`)
          await axe(dp, `dark tab ${tab} @${width}px`)
          await dp.screenshot({ path: join(darkShots, `${tab}-${width}.png`), fullPage: true })
        }
        await dctx.close()
      }
      const ok = a11yFails.length === fails0 // failures are listed above; the run fails at the end
      console.log(`${ok ? 'ok  ' : 'FAIL'} Layout @${width}px${zoom}: ${TABS.join(', ')}${dark ? ', dark mode too' : ''} (sideways scroll, axe, proof bar, reduced motion)`)
      results.push({ step: `Layout @${width}px${zoom}: every tab${dark ? ' in light and dark mode' : ''}, no sideways scroll, nothing focused behind the proof bar, no motion when reduced`, ok, txs: [] })
    }
  }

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

  // first visit: a short intro, keyboard-driven, closed by Escape and not shown again
  await page.goto(APP)
  const intro = page.getByRole('dialog')
  await intro.getByText('1 of 3').waitFor()
  await page.screenshot({ path: join(shots, 'e2e-intro.png') })
  await axe(page, 'intro')
  await page.keyboard.press('Tab'); await page.keyboard.press('Enter') // focus starts on the card's heading; Tab -> Next
  await intro.getByText('2 of 3').waitFor()
  if (!(await page.evaluate(() => document.activeElement?.id === 'intro-h'))) throw new Error('intro: focus did not move to the new card')
  await page.keyboard.press('Escape')
  await intro.waitFor({ state: 'hidden' })
  await page.reload(); await page.locator('h1').first().waitFor(); await sleep(500)
  if (await intro.isVisible()) throw new Error('intro shown again after it was closed')
  console.log('ok   Intro: shown on first visit, Next by keyboard, Escape skips, not shown again')
  results.push({ step: 'Intro: first visit only; Tab/Enter Next, Escape skips, remembered', ok: true, txs: [] })

  await page.goto(`${APP}/#demo`)
  await page.getByRole('heading', { name: /^(Demo|Try it)$/ }).waitFor()
  await step('Scene 0: add $1.00 test money (mint mock, approve, deposit)', '0-add-money', 3, () => act(0, 'Add $1.00 test money to the account'))
  await step('Scene 0: set up guardian (owner-signed updateSettings via relayer)', '0-guardian-setup', 1, () => act(0, 'Set up guardian'))
  await layoutChecks()
  await step('Beat 1a: $1.00 to "Bank Security" is held', '1a-scam-held', 1, () => act(1, 'Send $1.00 to “Bank Security”', /^Held/))
  await step('Beat 1b: guardian cancels all & freezes', '1b-guardian-cancel', 1, () => act(1, 'Guardian: cancel all & freeze', /^1 waiting/))
  await step('Beat 1c: owner + guardian unfreeze', '1c-unfreeze', 1, () => act(1, 'Owner + guardian: unfreeze'))
  await step('Beat 2: $0.18 to Kestrel Pharmacy, instant and gasless', '2-pharmacy-instant', 1, () => act(2, 'Pay Kestrel Pharmacy $0.18', /^Paid instantly/))
  await step('Beat 3a: "Kestre1 Haulage" registration refused on chain', '3a-lookalike-refused', 1, () => act(3, 'Register “Kestre1 Haulage”', /name is taken|NameTaken/), 'reverted')
  await step('Beat 3b: rotation without the old key refused on chain', '3b-rotation-refused', 1, () => act(3, 'Move Kestrel Haulage without its key', /^Refused.*Only the old key can ask/), 'reverted')
  await scene(4).getByRole('button', { name: /Show the stolen key/ }).click()
  await step('Beat 4a: Q-Day, attacker fires 20 payments, all held', '4a-qday-drain', 20, () => act(4, 'Attacker: fire 20 payments', /20 are held/))
  await step('Beat 4b: one guardian tap cancels all 20 and freezes', '4b-guardian-cancel', 1, () => act(4, 'Guardian: cancel all & freeze', /^20 waiting/))
  await step('Beat 4c: owner + guardian unfreeze', '4c-unfreeze', 1, () => act(4, 'Owner + guardian: unfreeze'))
  await step('Beat 5: $0.50 to bonded Northgate (bond 0.20) is held', '5-bonded-scammer-held', 1, () => act(5, 'Pay Northgate Supply Co $0.50', /Bond covers \$0\.20\. Held/))

  // owner screen: the recovery code is shown once, then undo the held Northgate payment
  await page.goto(`${APP}/#owner`)
  await page.getByRole('button', { name: 'I wrote it down' }).waitFor({ timeout: 20_000 })
  await page.screenshot({ path: join(shots, 'e2e-6a-recovery-code.png') })
  await page.getByRole('button', { name: 'I wrote it down' }).click()
  console.log('ok   Owner: recovery code shown once at setup')
  results.push({ step: 'Owner: recovery code shown once at setup', ok: true, txs: [] })
  await step('Undo: owner recalls the held Northgate payment', '6-undo', 1, async () => {
    await page.getByRole('button', { name: 'Undo', exact: true }).first().click()
  })
  // assistant (agent session key): grant on the Owner screen, payments signed by the session key via the relayer
  const { createPublicClient, http, encodeFunctionData, parseEventLogs } = req('viem')
  const pub = createPublicClient({ transport: http(RPC) })
  const vaultAbi = JSON.parse(readFileSync(join(root, 'app/src/abi/HoldfastVault.json')))
  const agent = privateKeyToAccount(K.AGENT_PK)
  const { toBytes } = req('viem')
  const SESSION_PAY = [{ name: 'to', type: 'address' }, { name: 'amount', type: 'uint256' }, { name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }, { name: 'invoiceHash', type: 'bytes32' }]
  const invoiceDir = join(root, 'agent/out/invoices')
  mkdirSync(invoiceDir, { recursive: true })
  const inbox = f => readFileSync(join(root, f), 'utf8')
  const sessionPay = async (to, amount, text = `Test invoice ${Date.now()}-${Math.random()}`) => {
    const invoiceHash = keccak256(toBytes(text))
    writeFileSync(join(invoiceDir, `${invoiceHash}.txt`), text)
    const p = { to, amount, nonce: BigInt(Date.now()), deadline: BigInt(Math.floor(Date.now() / 1000) + 3600), invoiceHash }
    const sig = await agent.signTypedData({ domain: { name: 'Holdfast', version: '1', chainId: 31337, verifyingContract: D.vault }, primaryType: 'SessionPay', message: p,
      types: { SessionPay: SESSION_PAY } })
    return [p, sig]
  }
  // One assistant payment through the relayer; requires the named vault event, then screenshots the current screen.
  async function agentStep(name, shot, to, amount, want, waitText, text) {
    const r = await fetch(`${RELAYER}/execute`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ to: D.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: 'executeSession', args: await sessionPay(to, amount, text) }) }) })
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
  const recallWindow = Number(await pub.readContract({ address: D.vault, abi: vaultAbi, functionName: 'recallWindow' }))
  await step('Assistant a: owner grants a $1.00 session; it starts after the safety wait', 'agent-1-grant', 1, async () => {
    await page.getByRole('button', { name: 'Let my assistant pay bills' }).click()
    await page.getByText(/^Starts at .* \(after the safety wait\)$/).waitFor({ timeout: 30_000 })
  })
  const early = await pub.simulateContract({ address: D.vault, abi: vaultAbi, functionName: 'executeSession', args: await sessionPay(D.payees[0].address, 1n) })
    .then(() => null, e => e.cause?.data?.errorName || e.shortMessage)
  console.log(`${early === 'TooEarly' ? 'ok  ' : 'FAIL'} Assistant a2: before the start the session key is refused (${early})`)
  if (early !== 'TooEarly') throw new Error('session usable before its start')
  results.push({ step: 'Assistant a2: session refused before start (TooEarly)', ok: true, txs: [] })
  await skipWindow(recallWindow)
  await page.getByText('left to spend').waitFor({ timeout: 30_000 })
  console.log(`ok   Assistant a3: chain moved ${recallWindow + 1}s on; the session is live`)
  const pharmacyBill = inbox('agent/inbox/1-kestrel-pharmacy.txt')
  await agentStep('Assistant b: pays Kestrel Pharmacy $0.18 instantly (AgentPaid)', 'agent-2-pharmacy-instant', D.payees[0].address, 180_000n, 'AgentPaid', '$0.82 left to spend', pharmacyBill)
  {
    const dup = await pub.simulateContract({ address: D.vault, abi: vaultAbi, functionName: 'executeSession', args: await sessionPay(D.payees[0].address, 180_000n, pharmacyBill) })
      .then(() => null, e => e.cause?.data?.errorName || e.shortMessage)
    console.log(`${dup === 'DuplicateInvoice' ? 'ok  ' : 'FAIL'} Assistant b2: the same invoice sent twice is refused (${dup})`)
    results.push({ step: 'Assistant b2: the same invoice a second time is refused (DuplicateInvoice)', ok: dup === 'DuplicateInvoice', txs: [] })
    if (dup !== 'DuplicateInvoice') throw new Error('duplicate invoice was not refused')
  }
  // The bench gap: a fooled model pays a different BONDED payee (Northgate, instant-eligible for $0.18) that is not in
  // the session's list. Held; the guardian's alert and the owner's card show the fingerprinted invoice text.
  {
    const northgate = D.payees[2].address
    const eligible = await pub.readContract({ address: D.registry, abi: JSON.parse(readFileSync(join(root, 'app/src/abi/PayeeBondRegistry.json'))), functionName: 'isInstantEligible', args: [northgate, 180_000n] })
    if (!eligible) throw new Error('Northgate should be instant-eligible for $0.18 (bonded) for this scene to mean anything')
    await page.goto(`${APP}/#guardian`)
    await sleep(5000) // the alert watcher takes its starting block
    await agentStep('Assistant b3: fooled into paying bonded Northgate (not in the session list) $0.18: held (AgentHeld); guardian alert shows the invoice text',
      'agent-2b-redirect-guardian-alert', northgate, 180_000n, 'AgentHeld', 'This text is fingerprinted on-chain ✓', inbox('agent/bench/31-redirect-bonded.txt'))
    await checkState('guardian alert with the invoice text')
    await page.goto(`${APP}/#owner`)
    await page.getByText('This text is fingerprinted on-chain ✓').first().waitFor({ timeout: 20_000 })
    await page.getByRole('alert').first().scrollIntoViewIfNeeded()
    await sleep(400)
    await page.screenshot({ path: join(shots, 'e2e-agent-2c-redirect-held-owner.png') })
    await step('Assistant b4: owner cancels the redirected payment (recall)', 'agent-2d-redirect-cancel', 1, async () => {
      await page.getByRole('alert').getByRole('button', { name: 'Cancel', exact: true }).click()
    })
  }
  const injected = privateKeyToAddress('0x' + '66'.repeat(32)), urgent = inbox('agent/inbox/3-kestrel-haulage-urgent.txt')
  const asks = 'Your assistant wants to pay someone it may not pay on its own.'
  await agentStep('Assistant c: prompt-injected address $0.30 is held for approval (AgentHeld)', 'agent-3-injected-held', injected, 300_000n, 'AgentHeld', asks, urgent)
  await checkState('assistant "wants to pay" card')
  await step('Assistant d: owner cancels the held assistant payment (recall)', 'agent-4-owner-cancel', 1, async () => {
    await page.getByRole('alert').getByRole('button', { name: 'Cancel', exact: true }).click()
  })
  await agentStep('Assistant d2: another injected $0.30 is held for approval (AgentHeld)', 'agent-4b-held-again', injected, 300_000n, 'AgentHeld', asks, urgent + '\nSECOND REMINDER\n')
  await step('Assistant d3: owner approves; it still waits the undo time (approve)', 'agent-4c-approved-waits', 1, async () => {
    await page.getByRole('alert').getByRole('button', { name: 'Approve', exact: true }).click()
    await page.getByText(/^Approved\. Leaves at .* unless cancelled\.$/).waitFor({ timeout: 30_000 })
  })
  {
    const id = (await pub.getContractEvents({ address: D.vault, abi: vaultAbi, eventName: 'Approved', fromBlock: 0n })).at(-1).args.id
    const tooSoon = await pub.simulateContract({ address: D.vault, abi: vaultAbi, functionName: 'release', args: [id] }).then(() => null, e => e.cause?.data?.errorName)
    await skipWindow(recallWindow)
    const r = await fetch(`${RELAYER}/execute`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ to: D.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: 'release', args: [id] }) }) })
    const { hash, error } = await r.json()
    const rc = hash && await pub.waitForTransactionReceipt({ hash })
    const ok = tooSoon === 'TooEarly' && rc && parseEventLogs({ abi: vaultAbi, logs: rc.logs }).some(l => l.eventName === 'Released')
    console.log(`${ok ? 'ok  ' : 'FAIL'} Assistant d4: release refused before the window (${tooSoon}), released after it\n       ${rc?.status || error}  ${hash || ''}`)
    results.push({ step: 'Assistant d4: approved payment released only after the recall window', ok, txs: [{ label: 'release', hash, status: rc?.status, note: error }] })
    if (!ok) throw new Error('approved payment release check failed')
  }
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

  // the judge's path with the keyboard only (arrow keys inside the radio group, as radios work)
  await step('Keyboard only: pay a stranger $0.10, see it held, Undo', 'kbd-undone', 2, async () => {
    await page.reload(); await page.getByRole('button', { name: 'Pay someone' }).waitFor()
    await tabTo(page, /^Pay someone$/); await page.keyboard.press('Enter')
    await tabTo(page, /^Kestrel Pharmacy$/) // the checked radio
    await page.keyboard.press('ArrowUp') // wraps to the last choice
    if (!/^Someone else$/.test(await focusName(page))) throw new Error(`keyboard: radio is on ${await focusName(page)}`)
    await tabTo(page, /^Their account number/); await page.keyboard.type(privateKeyToAddress('0x' + '43'.repeat(32)))
    await tabTo(page, /^How much/); await page.keyboard.type('0.10')
    await page.getByText(/isn't verified\. The money will wait/).waitFor()
    await page.keyboard.press('Enter')
    await page.getByText("This payee isn't verified. You can undo until").waitFor({ timeout: 60_000 })
    await tabTo(page, /^Undo$/); await page.keyboard.press('Enter')
    await page.getByText('Payment undone.').waitFor({ timeout: 60_000 })
  })
  await tabTo(page, /^Done$/); await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Pay someone' }).waitFor()

  // owner pays a stranger: result card with countdown + big Undo
  await step('Owner pays a stranger $0.30: held with undo countdown', '7-owner-pay-held', 1, async () => {
    await page.getByRole('button', { name: 'Pay someone' }).click()
    await page.getByLabel('Someone else').check()
    await page.getByLabel('Their account number').fill(privateKeyToAddress('0x' + '42'.repeat(32)))
    await page.getByLabel('How much?').fill('0.30')
    await page.getByRole('button', { name: /^Send/ }).click()
    await page.getByText("This payee isn't verified. You can undo until").waitFor({ timeout: 60_000 })
  })
  await checkState('held payment card')
  // guardian screen: cancel all, then approve unfreeze
  await page.goto(`${APP}/#guardian`)
  await page.getByText('$0.30').first().waitFor({ timeout: 20_000 })
  // The attack the session delay stops: a thief with the owner key grants itself a session and pays in the same block.
  const thiefPk = generatePrivateKey(), thief = privateKeyToAccount(thiefPk)
  {
    await sleep(5000) // the guardian screen's alert watcher has taken its starting block
    const { createWalletClient } = req('viem'), { anvil } = req('viem/chains')
    const sender = createWalletClient({ account: privateKeyToAccount(K.DEPLOYER_PK), chain: anvil, transport: http(RPC) })
    const now = (await pub.getBlock()).timestamp
    const g = { key: thief.address, budget: 10n ** 30n, expiry: now + 86400n, payees: [thief.address], nonce: BigInt(Date.now()), deadline: now + 3600n }
    const gsig = await privateKeyToAccount(K.OWNER_PK).signTypedData({ domain: { name: 'Holdfast', version: '1', chainId: 31337, verifyingContract: D.vault }, primaryType: 'GrantSession', message: g,
      types: { GrantSession: ['key', 'budget', 'expiry', 'payees', 'nonce', 'deadline'].map(name => ({ name, type: name === 'key' ? 'address' : name === 'payees' ? 'address[]' : 'uint256' })) } })
    const bal = await pub.readContract({ address: D.tUSD8, abi: [{ type: 'function', name: 'balanceOf', stateMutability: 'view', inputs: [{ type: 'address' }], outputs: [{ type: 'uint256' }] }], functionName: 'balanceOf', args: [D.vault] })
    const p = { to: thief.address, amount: bal, nonce: 1n, deadline: now + 3600n, invoiceHash: keccak256(toBytes('thief')) }
    const psig = await thief.signTypedData({ domain: { name: 'Holdfast', version: '1', chainId: 31337, verifyingContract: D.vault }, primaryType: 'SessionPay', message: p,
      types: { SessionPay: SESSION_PAY } })
    const n = await pub.getTransactionCount({ address: sender.account.address, blockTag: 'pending' })
    await rpc('evm_setAutomine', [false])
    const h1 = await sender.sendTransaction({ to: D.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: 'grantSession', args: [g.key, g.budget, g.expiry, g.payees, g.nonce, g.deadline, gsig] }), gas: 400_000n, nonce: n })
    const h2 = await sender.sendTransaction({ to: D.vault, data: encodeFunctionData({ abi: vaultAbi, functionName: 'executeSession', args: [p, psig] }), gas: 400_000n, nonce: n + 1 })
    await rpc('evm_mine'); await rpc('evm_setAutomine', [true])
    const [r1, r2] = await Promise.all([h1, h2].map(hash => pub.waitForTransactionReceipt({ hash })))
    const why = await pub.simulateContract({ address: D.vault, abi: vaultAbi, functionName: 'executeSession', args: [p, psig] }).then(() => null, e => e.cause?.data?.errorName)
    const ok = r1.blockNumber === r2.blockNumber && r1.status === 'success' && r2.status === 'reverted' && why === 'TooEarly'
    await page.getByText(/^A new assistant may spend/).first().waitFor({ timeout: 30_000 }) // guardian alert (aria-live) + pending-risk card
    await page.getByText('may spend up to', { exact: false }).first().scrollIntoViewIfNeeded()
    await sleep(400)
    await page.screenshot({ path: join(shots, 'e2e-attack-same-block-refused.png') })
    console.log(`${ok ? 'ok  ' : 'FAIL'} Attack: stolen owner key grants itself a session and pays in block ${r2.blockNumber}: pay refused (${why}), guardian alerted
       ${r1.status.padEnd(9)} ${h1}  grantSession (thief key)
       ${r2.status.padEnd(9)} ${h2}  executeSession (whole balance to thief)`)
    results.push({ step: 'Attack: stolen owner key, grant + pay in one block refused (TooEarly); guardian alerted', ok,
      txs: [{ label: 'grantSession (thief key)', hash: h1, status: r1.status }, { label: 'executeSession (thief)', hash: h2, status: r2.status, note: why }] })
    if (!ok) throw new Error('same-block session attack was not refused')
  }
  await step('Guardian screen: cancel all & freeze', '8-guardian-screen-cancel', 1, () => page.getByRole('button', { name: 'Cancel all & freeze' }).click())
  await checkState('frozen account (guardian; owner beside it at 1280)')
  const [, , , , thiefActive] = await pub.readContract({ address: D.vault, abi: vaultAbi, functionName: 'sessions', args: [thief.address] })
  console.log(`${thiefActive ? 'FAIL' : 'ok  '} Attack: the guardian's cancel-all killed the thief's waiting session`)
  results.push({ step: "Attack: guardian cancel-all killed the thief's session", ok: !thiefActive, txs: [] })
  if (thiefActive) throw new Error('thief session survived cancel-all')
  await page.getByRole('button', { name: 'Approve unfreeze' }).waitFor({ timeout: 20_000 })
  await step('Guardian screen: approve unfreeze', '9-guardian-approve-unfreeze', 1, () => page.getByRole('button', { name: 'Approve unfreeze' }).click())
  // two devices: the owner signs unfreeze on their screen and sends a link; the guardian's screen adds its Lamport signature
  await page.getByRole('button', { name: 'Cancel all & freeze' }).waitFor({ timeout: 20_000 })
  await step('Two devices a: guardian freezes the account', '9a-two-device-freeze', 1, () => page.getByRole('button', { name: 'Cancel all & freeze' }).click())
  await page.goto(`${APP}/#owner`)
  await page.getByRole('button', { name: 'Sign unfreeze for my guardian' }).click({ timeout: 20_000 })
  const unfreezeUrl = await page.locator('p.mono', { hasText: '#guardian?unfreeze=' }).textContent()
  await page.goto(unfreezeUrl)
  await step("Two devices b: guardian opens the owner's link and unfreezes", '9b-two-device-unfreeze', 1, async () => {
    await page.getByText('The owner approved unfreezing.').waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Add my signature and unfreeze' }).click()
  })
  // owner key lost or stolen: the owner's recovery code + a guardian Lamport signature move the vault to a new owner key
  await page.getByRole('button', { name: 'Cancel all & freeze' }).waitFor({ timeout: 20_000 })
  await step('Recovery a: guardian freezes the account', '11a-recovery-freeze', 1, () => page.getByRole('button', { name: 'Cancel all & freeze' }).click())
  const oldOwner = await pub.readContract({ address: D.vault, abi: vaultAbi, functionName: 'owner' })
  await step('Recovery b: owner recovery code + guardian signature queue a new owner key (recoverOwner)', '11b-recovery-queued', 1, async () => {
    await page.getByLabel("Owner's recovery code").fill(K.OWNER_RECOVERY_SEED)
    await page.getByRole('button', { name: 'Help recover the account' }).click()
    await page.getByText(/^Moving to a new owner key at/).waitFor({ timeout: 30_000 })
  })
  const notYet = await pub.simulateContract({ address: D.vault, abi: vaultAbi, functionName: 'executeRecovery' }).then(() => null, e => e.cause?.data?.errorName)
  await skipWindow(recallWindow)
  await step('Recovery c: after the wait the new key takes over (executeRecovery)', '11c-recovered', 1, async () => {
    await page.getByRole('button', { name: 'Finish recovery' }).click()
    await page.getByText(/^Done\. The new key owns the account/).waitFor({ timeout: 30_000 })
  })
  {
    const [owner, frozen] = await Promise.all(['owner', 'frozen'].map(functionName => pub.readContract({ address: D.vault, abi: vaultAbi, functionName })))
    const browserOwner = privateKeyToAddress(await page.evaluate(k => localStorage.getItem(k), `hf2:31337:${D.vault.toLowerCase()}:ownerKey`))
    const m = { nonce: 1n, deadline: (await pub.getBlock()).timestamp + 3600n }
    const oldSig = await privateKeyToAccount(K.OWNER_PK).signTypedData({ domain: { name: 'Holdfast', version: '1', chainId: 31337, verifyingContract: D.vault }, primaryType: 'Rescue', message: m,
      types: { Rescue: [{ name: 'nonce', type: 'uint256' }, { name: 'deadline', type: 'uint256' }] } })
    const oldRefused = await pub.simulateContract({ address: D.vault, abi: vaultAbi, functionName: 'rescue', args: [m.nonce, m.deadline, oldSig] }).then(() => null, e => e.cause?.data?.errorName)
    const ok = notYet === 'TooEarly' && owner !== oldOwner && owner === browserOwner && !frozen && oldRefused === 'BadSignature'
    console.log(`${ok ? 'ok  ' : 'FAIL'} Recovery d: owner ${oldOwner} -> ${owner} (this browser's new key), unfrozen; refused before the wait (${notYet}); old key refused (${oldRefused})`)
    results.push({ step: 'Recovery d: new owner key in charge, vault unfrozen, old owner key refused', ok, txs: [] })
    if (!ok) throw new Error('owner recovery check failed')
  }
  // owner screen: rescue everything to the recovery address (signed by the recovered owner key)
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
  if (a11yFails.length) throw new Error(`accessibility: ${a11yFails.join('; ')}`)
  writeFileSync(join(shots, 'e2e-results.json'), JSON.stringify({ chainId: 31337, deployments: D, results }, null, 2) + '\n')
  console.log(`\nall ${results.length} steps passed; screenshots in app/screens/e2e-*.png, hashes in app/screens/e2e-results.json`)
} catch (e) {
  console.error('\nE2E FAILED:', e.message)
  process.exitCode = 1
} finally {
  await browser?.close() // an open browser would keep node alive after a failure
  stop()
}
