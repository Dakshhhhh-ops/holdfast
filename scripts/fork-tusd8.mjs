// Holdfast against the REAL tUSD8 contract, on a local anvil fork of Aevum testnet (chain 44005).
// Nothing is sent to the live chain: every tx goes to the fork on 127.0.0.1. Keys are fresh throwaway keys.
//   node scripts/fork-tusd8.mjs        (needs Foundry, contracts built by forge, app/node_modules)
// Steps: fork -> mint real tUSD8 by impersonating its masterMinter -> deploy Registry + Factory + vault ->
// deposit, hold + recall, bond + instant pay, cancel-all (Lamport), unfreeze, FiatToken blacklist + pause, rescue.
// Writes docs/fork-tusd8.md.
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = fileURLToPath(new URL('../', import.meta.url))
const req = createRequire(join(root, 'app/package.json'))
const { createPublicClient, createWalletClient, http, defineChain, parseAbi, formatUnits, parseEther, keccak256, encodeAbiParameters, BaseError } = req('viem')
const { privateKeyToAccount, generatePrivateKey } = req('viem/accounts')
const { genKeypair, sign, guardianMessage } = await import(new URL('../app/src/lamport.js', import.meta.url))

const FORK_URL = process.env.FORK_URL || 'https://rpc-test.qday.info'
const TUSD8 = '0x456569838f1d43009A91ebA4263147Afd7233483'
const IDENTITY = '0xF45E7f39Caba1d2055f613970575a7e7069636Be' // QDay ERC-8004 registry, as Deploy.s.sol uses on 44005
const PORT = 8547, RPC = `http://127.0.0.1:${PORT}`
const U = n => BigInt(Math.round(n * 1e6))
const exe = n => { const p = join(homedir(), '.foundry', 'bin', n + (process.platform === 'win32' ? '.exe' : '')); return existsSync(p) ? p : n }

const fiat = parseAbi([
  'function masterMinter() view returns (address)', 'function blacklister() view returns (address)', 'function pauser() view returns (address)',
  'function configureMinter(address,uint256) returns (bool)', 'function mint(address,uint256) returns (bool)',
  'function blacklist(address)', 'function unBlacklist(address)', 'function pause()', 'function unpause()', 'function paused() view returns (bool)',
  'function isBlacklisted(address) view returns (bool)', 'function balanceOf(address) view returns (uint256)', 'function approve(address,uint256) returns (bool)',
  'function name() view returns (string)', 'function decimals() view returns (uint8)'])
const vaultAbi = parseAbi([
  'struct Pay { address to; uint256 amount; uint256 nonce; uint256 deadline; }',
  'function deposit(uint256)', 'function execute(Pay p, bytes sig) returns (uint256)', 'function recall(uint256 id, uint256 nonce, bytes sig)',
  'function release(uint256 id)', 'function rescue(uint256 nonce, uint256 deadline, bytes sig)', 'function held() view returns (uint256)',
  'function frozen() view returns (bool)', 'function guardianNonce() view returns (uint256)', 'function nextId() view returns (uint256)',
  'function guardianCancelAll(bytes32[256] sig, bytes32[256] otherHalves, bytes32 nextPkHash)',
  'function unfreeze(uint256 nonce, uint256 deadline, bytes ownerSig, bytes32[256] sig, bytes32[256] otherHalves, bytes32 nextPkHash)',
  'event Held(uint256 indexed id, address indexed to, uint256 amount, uint256 releaseAt)', 'error Frozen()', 'error NotHeld()', 'error TooEarly()', 'error Insufficient()'])
const art = n => JSON.parse(readFileSync(join(root, `contracts/out/${n}.sol/${n}.json`)))

// ---- 1. anvil fork (shanghai, 1 gwei, like local-e2e and the dry run)
execFileSync(exe('forge'), ['build'], { cwd: join(root, 'contracts'), stdio: ['ignore', 'ignore', 'inherit'] })
const anvil = spawn(exe('anvil'), ['--fork-url', FORK_URL, '--chain-id', '44005', '--hardfork', 'shanghai', '--port', String(PORT), '--silent',
  '--gas-price', '1000000000', '--base-fee', '0', '--retries', '10', '--timeout', '60000', '--fork-retry-backoff', '1000'], { stdio: 'ignore' })
process.on('exit', () => anvil.kill())
const raw = async (m, p = []) => { const r = await (await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: m, params: p }) })).json(); if (r.error) throw new Error(`${m}: ${r.error.message}`); return r.result }
for (let i = 0; ; i++) { try { await raw('eth_chainId'); break } catch { if (i > 300) throw new Error('anvil fork did not start'); await new Promise(r => setTimeout(r, 200)) } }

const chain = defineChain({ id: 44005, name: 'Aevum fork', nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 }, rpcUrls: { default: { http: [RPC] } } })
const pub = createPublicClient({ chain, transport: http(RPC, { timeout: 120_000, retryCount: 5 }) })
const forkBlock = (await pub.getBlockNumber())
const fund = a => raw('anvil_setBalance', [a, '0x' + parseEther('10').toString(16)])
const acct = () => privateKeyToAccount(generatePrivateKey())
const A = { deployer: acct(), owner: acct(), minter: acct(), payee: acct(), stranger: acct(), stranger2: acct(), recovery: acct() }
for (const a of Object.values(A)) await fund(a.address)
const wallet = a => createWalletClient({ account: a, chain, transport: http(RPC, { timeout: 120_000 }) })
const rows = [], fails = []
const tok = (fn, ...args) => pub.readContract({ address: TUSD8, abi: fiat, functionName: fn, args })
const bal = a => tok('balanceOf', a).then(v => formatUnits(v, 6))
const send = async (who, tx) => {
  const w = typeof who === 'string' ? createWalletClient({ account: who, chain, transport: http(RPC) }) : wallet(who)
  const hash = tx.bytecode ? await w.deployContract(tx) : await w.writeContract(tx)
  const rc = await pub.waitForTransactionReceipt({ hash })
  if (rc.status !== 'success') throw new Error(`reverted: ${hash}`)
  return rc
}
// a step: runs fn, logs one row with the tx hash, gas and a balance line from check()
async function step(name, fn, check) {
  try {
    const rc = await fn()
    const c = await check()
    rows.push({ name, hash: rc?.transactionHash ?? '', gas: rc ? String(rc.gasUsed) : '', pass: c.ok, note: c.note })
  } catch (e) {
    const msg = e instanceof BaseError ? e.shortMessage : e.message
    rows.push({ name, hash: '', gas: '', pass: false, note: msg.split('\n')[0] }); fails.push(`${name}: ${msg}`)
  }
  const r = rows.at(-1); console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${name}  ${r.hash} gas ${r.gas}  ${r.note}`)
}
// expect a revert: no tx lands (eth_call simulation of the same call), records the revert reason
async function expectRevert(name, who, tx, check) {
  let reason = null
  try { await pub.simulateContract({ account: who.address ?? who, ...tx }); } catch (e) { const r = e.walk?.(x => x.name === 'ContractFunctionRevertedError'); reason = `reverted: ${r?.reason ?? r?.data?.errorName ?? e.shortMessage}` }
  const c = await check()
  rows.push({ name, hash: '(eth_call, reverted)', gas: '', pass: !!reason && c.ok, note: `${reason ?? 'did NOT revert'}; ${c.note}` })
  if (!reason) fails.push(`${name}: expected a revert`)
  const r = rows.at(-1); console.log(`${r.pass ? 'PASS' : 'FAIL'}  ${name}  ${r.note}`)
}
const warp = async s => { await raw('evm_increaseTime', [s]); await raw('evm_mine') }
const impersonate = async a => { await raw('anvil_impersonateAccount', [a]); await fund(a) }

console.log(`fork of ${FORK_URL} at block ${forkBlock}; token ${await tok('name')} (${await tok('decimals')} decimals) at ${TUSD8}`)

// ---- 2. real tUSD8 on the fork: the masterMinter (a contract) is impersonated and adds our minter
const master = await tok('masterMinter'), blacklister = await tok('blacklister'), pauser = await tok('pauser')
await impersonate(master)
await step('masterMinter.configureMinter(minter, 100 tUSD8) [impersonated]', () => send(master, { address: TUSD8, abi: fiat, functionName: 'configureMinter', args: [A.minter.address, U(100)] }), async () => ({ ok: true, note: `masterMinter ${master}` }))
await step('tUSD8.mint(owner, 10)', () => send(A.minter, { address: TUSD8, abi: fiat, functionName: 'mint', args: [A.owner.address, U(10)] }), async () => { const b = await bal(A.owner.address); return { ok: b === '10', note: `owner ${b}` } })
await step('tUSD8.mint(payee, 1)', () => send(A.minter, { address: TUSD8, abi: fiat, functionName: 'mint', args: [A.payee.address, U(1)] }), async () => { const b = await bal(A.payee.address); return { ok: b === '1', note: `payee ${b}` } })

// ---- 3. deploy with the same constructor args as contracts/script/Deploy.s.sol (forge script would overwrite the live
// broadcast log in contracts/broadcast/*/44005, so the deploy is done here from the forge build output)
const Reg = art('PayeeBondRegistry'), Fac = art('HoldfastFactory'), Vault = art('HoldfastVault')
let registry, factory, vault
await step('deploy PayeeBondRegistry(token = real tUSD8)', async () => { const rc = await send(A.deployer, { abi: Reg.abi, bytecode: Reg.bytecode.object, args: [TUSD8, A.deployer.address, 86400n, 30n * 86400n, 30n * 86400n, IDENTITY] }); registry = rc.contractAddress; return rc }, async () => ({ ok: !!registry, note: registry }))
await step('deploy HoldfastFactory(token = real tUSD8)', async () => { const rc = await send(A.deployer, { abi: Fac.abi, bytecode: Fac.bytecode.object, args: [TUSD8, registry] }); factory = rc.contractAddress; return rc }, async () => ({ ok: !!factory, note: factory }))
const gSeed = keccak256(encodeAbiParameters([{ type: 'bytes32' }], [generatePrivateKey()]))
const keys = [0, 1, 2].map(i => { let s = gSeed; for (let j = 0; j < i; j++) s = keccak256(s); return genKeypair(s) })
const ownerRecoveryHash = keccak256(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [generatePrivateKey(), 0n])))
await step('owner: factory.createVault(cap 1, window 300 s, guardian key #0)', async () => {
  const { result, request } = await pub.simulateContract({ account: A.owner, address: factory, abi: Fac.abi, functionName: 'createVault', args: [A.owner.address, U(1), 300n, keys[0].pkHash, A.recovery.address, ownerRecoveryHash] })
  vault = result; return send(A.owner, request)
}, async () => ({ ok: !!vault, note: vault }))
await step('registry.setVault(vault, true)', () => send(A.deployer, { address: registry, abi: Reg.abi, functionName: 'setVault', args: [vault, true] }), async () => ({ ok: true, note: '' }))
const V = { address: vault, abi: vaultAbi }
const vr = (fn, ...args) => pub.readContract({ ...V, functionName: fn, args })
const vb = async () => `vault ${await bal(vault)}, held ${formatUnits(await vr('held'), 6)}`
let nonce = 1n
const far = 2n ** 255n
const pay = async (to, amt) => { const rc = await send(A.owner, { ...V, functionName: 'execute', args: [{ to, amount: U(amt), nonce: nonce++, deadline: far }, '0x'] }); return rc }
const heldId = rc => rc.logs.find(l => l.address.toLowerCase() === vault.toLowerCase() && l.topics.length === 3)?.topics[1]

// (a) deposit
await step('(a) owner approve(vault, 3)', () => send(A.owner, { address: TUSD8, abi: fiat, functionName: 'approve', args: [vault, U(3)] }), async () => ({ ok: true, note: '' }))
await step('(a) owner vault.deposit(3 tUSD8)', () => send(A.owner, { ...V, functionName: 'deposit', args: [U(3)] }), async () => { const v = await bal(vault), o = await bal(A.owner.address); return { ok: v === '3' && o === '7', note: `vault ${v}, owner ${o}` } })

// (b) unverified payee: held, then recalled
let id
await step('(b) pay 0.5 to unverified address -> held', async () => { const rc = await pay(A.stranger.address, 0.5); id = BigInt(heldId(rc)); return rc }, async () => { const s = await bal(A.stranger.address); return { ok: s === '0' && formatUnits(await vr('held'), 6) === '0.5', note: `payee ${s}, ${await vb()}` } })
await step('(b) owner recall(id) = undo', () => send(A.owner, { ...V, functionName: 'recall', args: [id, nonce++, '0x'] }), async () => { const s = await bal(A.stranger.address), v = await bal(vault); return { ok: s === '0' && v === '3' && (await vr('held')) === 0n, note: `payee ${s}, ${await vb()}` } })

// (c) bonded payee: instant
await step('(c) payee approve(registry, 0.5)', () => send(A.payee, { address: TUSD8, abi: fiat, functionName: 'approve', args: [registry, U(0.5)] }), async () => ({ ok: true, note: '' }))
await step('(c) payee register("Kestrel Pharmacy", bond 0.5 tUSD8)', () => send(A.payee, { address: registry, abi: Reg.abi, functionName: 'register', args: ['Kestrel Pharmacy', U(0.5)] }), async () => { const r = await bal(registry), p = await bal(A.payee.address); return { ok: r === '0.5' && p === '0.5', note: `registry holds bond ${r}, payee ${p}` } })
await step('(c) pay 0.2 to bonded payee -> instant', () => pay(A.payee.address, 0.2), async () => { const p = await bal(A.payee.address), v = await bal(vault); return { ok: p === '0.7' && v === '2.8', note: `payee ${p}, ${await vb()}` } })

// (d) three held payments, guardian cancel-all with a real Lamport signature
const ids = []
for (const amt of [0.3, 0.4, 0.5]) await step(`(d) pay ${amt} to unverified address -> held`, async () => { const rc = await pay(A.stranger.address, amt); ids.push(BigInt(heldId(rc))); return rc }, async () => ({ ok: (await bal(A.stranger.address)) === '0', note: await vb() }))
await step('(d) guardianCancelAll (Lamport key #0 -> #1)', async () => {
  const m = guardianMessage(44005, vault, await vr('guardianNonce'), 'CANCEL_ALL', keys[1].pkHash), s = sign(keys[0].sk, m)
  return send(A.stranger2, { ...V, functionName: 'guardianCancelAll', args: [s.sig, s.otherHalves, keys[1].pkHash] }) // anyone can submit it; the Lamport sig is the authority
}, async () => { const f = await vr('frozen'), v = await bal(vault); return { ok: f && v === '2.8' && (await vr('held')) === 0n && (await bal(A.stranger.address)) === '0', note: `frozen ${f}, payee 0, ${await vb()}` } })
await warp(301)
await expectRevert('(d) release(cancelled id) after 301 s', A.stranger2, { ...V, functionName: 'release', args: [ids[0]] }, async () => ({ ok: (await bal(vault)) === '2.8', note: await vb() }))

// (e) unfreeze: owner + guardian key #1
await step('(e) unfreeze (owner + Lamport key #1 -> #2)', async () => {
  const m = guardianMessage(44005, vault, await vr('guardianNonce'), 'UNFREEZE', keys[2].pkHash), s = sign(keys[1].sk, m)
  return send(A.owner, { ...V, functionName: 'unfreeze', args: [nonce++, far, '0x', s.sig, s.otherHalves, keys[2].pkHash] })
}, async () => { const f = await vr('frozen'); return { ok: !f, note: `frozen ${f}, ${await vb()}` } })

// FiatToken edges: blacklist a payee with a held payment, then pause the token
await impersonate(blacklister)
let bid
await step('(edge) pay 0.6 to second unverified address -> held', async () => { const rc = await pay(A.stranger2.address, 0.6); bid = BigInt(heldId(rc)); return rc }, async () => ({ ok: true, note: await vb() }))
await step('(edge) tUSD8.blacklist(that payee) [blacklister impersonated]', () => send(blacklister, { address: TUSD8, abi: fiat, functionName: 'blacklist', args: [A.stranger2.address] }), async () => ({ ok: await tok('isBlacklisted', A.stranger2.address), note: `blacklister ${blacklister}` }))
await warp(301)
await expectRevert('(edge) release(held id) to blacklisted payee', A.owner, { ...V, functionName: 'release', args: [bid] }, async () => ({ ok: (await bal(vault)) === '2.8' && (await bal(A.stranger2.address)) === '0', note: `payee 0, ${await vb()}` }))
await step('(edge) owner recall(held id) after blacklist', () => send(A.owner, { ...V, functionName: 'recall', args: [bid, nonce++, '0x'] }), async () => ({ ok: (await vr('held')) === 0n && (await bal(vault)) === '2.8', note: await vb() }))
let pid
await step('(edge) pay 0.25 to unverified address -> held', async () => { const rc = await pay(A.stranger.address, 0.25); pid = BigInt(heldId(rc)); return rc }, async () => ({ ok: true, note: await vb() }))
await step('(edge) tUSD8.pause() [pauser impersonated]', () => send(pauser, { address: TUSD8, abi: fiat, functionName: 'pause' }), async () => ({ ok: await tok('paused'), note: `paused true` }))
await warp(301)
await expectRevert('(edge) release(held id) while token paused', A.owner, { ...V, functionName: 'release', args: [pid] }, async () => ({ ok: (await bal(vault)) === '2.8', note: `payee 0, ${await vb()}` }))
await expectRevert('(edge) rescue while token paused', A.owner, { ...V, functionName: 'rescue', args: [999n, far, '0x'] }, async () => ({ ok: (await bal(vault)) === '2.8', note: `recovery ${await bal(A.recovery.address)}, ${await vb()}` }))
await step('(edge) tUSD8.unpause()', () => send(pauser, { address: TUSD8, abi: fiat, functionName: 'unpause' }), async () => ({ ok: !(await tok('paused')), note: 'paused false' }))
await step('(edge) release(held id) after unpause', () => send(A.owner, { ...V, functionName: 'release', args: [pid] }), async () => { const s = await bal(A.stranger.address); return { ok: s === '0.25' && (await bal(vault)) === '2.55', note: `payee ${s}, ${await vb()}` } })

// (f) rescue everything to the recovery address
await step('(f) owner rescue() -> recovery address', () => send(A.owner, { ...V, functionName: 'rescue', args: [nonce++, far, '0x'] }), async () => { const r = await bal(A.recovery.address), v = await bal(vault); return { ok: r === '2.55' && v === '0', note: `recovery ${r}, vault ${v}` } })

anvil.kill()

// ---- report
const passed = rows.filter(r => r.pass).length
const table = `| # | Step | Tx (fork) | Gas | Result | Balances after (tUSD8) |\n|---|---|---|---|---|---|\n` +
  rows.map((r, i) => `| ${i + 1} | ${r.name} | ${r.hash.startsWith('0x') ? '`' + r.hash.slice(0, 10) + '…' + r.hash.slice(-6) + '`' : r.hash} | ${r.gas} | ${r.pass ? 'pass' : '**FAIL**'} | ${r.note.replaceAll('|', '/')} |`).join('\n')
const md = `# Holdfast on real tUSD8 (local fork)

${passed} of ${rows.length} steps passed. Run on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC.

This is a local anvil fork of Aevum testnet, not the live chain. Nothing here was sent to chain 44005. The fork copies live state at block ${forkBlock}, so the token below is the real tUSD8 contract code and storage, run on our machine.

## Setup

| Item | Value |
|---|---|
| Forked from | ${FORK_URL} (chain 44005) at block ${forkBlock} |
| Fork flags | \`anvil --fork-url ${FORK_URL} --chain-id 44005 --hardfork shanghai --gas-price 1000000000 --base-fee 0\` |
| Token | real tUSD8 \`${TUSD8}\` (Circle FiatToken v2.x behind a proxy, 6 decimals) |
| PayeeBondRegistry (fork) | \`${registry}\` |
| HoldfastFactory (fork) | \`${factory}\` |
| HoldfastVault (fork) | \`${vault}\` |
| Accounts | fresh throwaway keys, made each run, given 10 fork tQDAY with \`anvil_setBalance\` |

## How tUSD8 was minted on the fork

tUSD8 only lets configured minters mint. On the fork we called \`anvil_impersonateAccount\` on the token's \`masterMinter()\` (\`${master}\`, a contract). As that address it ran \`configureMinter(ourMinter, 100 tUSD8)\`. Our minter then called the real \`mint()\`. Balances in the table are read with \`balanceOf\` on the real token address. This only works on a fork. On the live chain we still have no minter role.

The blacklist and pause edges work the same way: we impersonated \`blacklister()\` and \`pauser()\` (both \`${blacklister}\`).

## Steps

Vault settings: instant cap 1 tUSD8, recall window 300 s, guardian = Lamport key #0. "eth_call, reverted" means the call was simulated and reverted, so no tx was mined.

${table}

## FiatToken edges

1. Blacklist. A payment of 0.6 tUSD8 was held for an address. The blacklister then blacklisted that address. After the 300 s window, \`release()\` reverts inside the token's \`transfer\`. The 0.6 stays in the vault. The owner can still \`recall()\` it, which frees it for other use.
2. Pause. While the token is paused, \`release()\` and \`rescue()\` both revert. No money moves, so held funds stay in the vault. After \`unpause()\`, the same held payment releases normally.
3. Limits. If the vault address itself were blacklisted, no transfer out of it could happen, including \`rescue()\`. Holdfast cannot work around a token issuer's freeze. Not run here.

## Reproduce

\`\`\`
node scripts/fork-tusd8.mjs
\`\`\`

Needs Foundry (\`anvil\`, \`forge\`), \`contracts/lib\` installed and \`app/node_modules\`. The Aevum RPC is sometimes slow; the fork retries 10 times. Takes about 1 to 3 minutes. It rewrites this file.
`
writeFileSync(join(root, 'docs/fork-tusd8.md'), md)
console.log(`\n${passed}/${rows.length} passed. Wrote docs/fork-tusd8.md`)
if (fails.length) { console.log('Failures:\n' + fails.join('\n')); process.exitCode = 1 }
process.exit()
