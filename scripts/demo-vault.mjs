// The hosted demo shares its owner key and guardian seed on purpose (test money only), so any visitor can freeze it,
// rescue it to the recovery address, spend it, or use up the guardian's shared keys. This checks it, and resets it.
//
//   node scripts/demo-vault.mjs            check the live demo vault; exit 1 if a judge would hit a broken demo
//   node scripts/demo-vault.mjs --reset    make a fresh demo vault (same token, registry, payees, keys) and point the app at it
//
// rescue() pays recoveryAddress at once, so it is only Q-Day safe if that address never signed a transaction (no public
// key on chain). --reset needs DEMO_RECOVERY_PK in .env: a fresh key that never signs anything and only exists so rescued
// test money can be got back. It refuses an address that has sent a transaction.
//
// --reset reuses deploy-aevum.mjs: with the vault cleared from contracts/deployments.json, its Seed step makes only a
// new vault (payees are already registered), sets the guardian to key #0 of the shared seed, deposits 2.5 MockTUSD8,
// tops up the owner and grants the bill-pay agent a session. docs/deployment.md keeps the original record plus one line.
// Then commit and push contracts/deployments.json, app/src/deployments.json and docs/deployment.md; Pages rebuilds.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, appendFileSync, copyFileSync, rmSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = fileURLToPath(new URL('../', import.meta.url))
const appReq = createRequire(join(root, 'app/package.json'))
const { createPublicClient, http, parseAbi, formatUnits, getAddress } = appReq('viem')
const { privateKeyToAddress } = appReq('viem/accounts')
const { genKeypair, seedAfter } = await import(new URL('../app/src/lamport.js', import.meta.url))
process.loadEnvFile(join(root, '.env'))

const depFile = join(root, 'contracts/deployments.json'), appDep = join(root, 'app/src/deployments.json'), md = join(root, 'docs/deployment.md')
const rpc = process.env.RPC_URL || 'https://rpc-test.qday.info'
const pub = createPublicClient({ transport: http(rpc, { timeout: 60_000, retryCount: 2 }) })
const vaultAbi = parseAbi(['function frozen() view returns (bool)', 'function owner() view returns (address)', 'function held() view returns (uint256)', 'function guardianPkHash() view returns (bytes32)', 'function guardianNonce() view returns (uint256)', 'function recoveryAddress() view returns (address)'])
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)'])
const MIN_FREE = 500_000n // 0.50 tUSD8: enough for every scene in the Try it tab
// one call at a time, each retried: the Aevum RPC drops requests often
const retry = async (what, f) => { for (let i = 1; ; i++) try { return await f() } catch (e) { if (i >= 8) throw new Error(`RPC ${rpc} did not answer ${what} after 8 tries: ${e.shortMessage || e.message}`) } }

// key #n of the shared seed. Each guardian action rotates once and bumps guardianNonce, so a vault set up with key #0
// is on key #guardianNonce, and the app jumps straight there (app/src/lamport.js catchUp): no limit on how many are used.
const guardianKey = n => genKeypair(seedAfter(process.env.GUARDIAN_SEED, n)).pkHash.toLowerCase()

async function check() {
  const d = JSON.parse(readFileSync(appDep))
  const v = { address: d.vault, abi: vaultAbi }
  const read = q => retry(q.functionName, () => pub.readContract(q))
  const frozen = await read({ ...v, functionName: 'frozen' }), owner = await read({ ...v, functionName: 'owner' })
  const held = await read({ ...v, functionName: 'held' }), gk = await read({ ...v, functionName: 'guardianPkHash' })
  const k = await read({ ...v, functionName: 'guardianNonce' }), recovery = await read({ ...v, functionName: 'recoveryAddress' })
  const recoverySent = await retry('eth_getTransactionCount', () => pub.getTransactionCount({ address: recovery }))
  const bal = await read({ address: d.tUSD8, abi: erc20, functionName: 'balanceOf', args: [d.vault] })
  const problems = [
    frozen && 'frozen (a guardian cancel-all froze it)',
    recoverySent > 0 && `recovery address ${recovery} has sent ${recoverySent} transaction(s), so rescue() is not Q-Day safe`,
    getAddress(owner) !== getAddress(d.owner) && `owner changed to ${owner} (an owner recovery ran)`,
    bal - held < MIN_FREE && `only ${formatUnits(bal - held, 6)} tUSD8 free (rescued or spent)`,
    /^0x0+$/.test(gk) ? 'no guardian set' : guardianKey(k) !== gk.toLowerCase() && `guardian is not shared key #${k} (someone set their own key)`,
  ].filter(Boolean)
  console.log(`demo vault ${d.vault}: balance ${formatUnits(bal, 6)}, held ${formatUnits(held, 6)}, frozen ${frozen}, guardian key #${k}, recovery address ${recovery} has sent ${recoverySent} tx`)
  console.log(problems.length ? `NEEDS RESET: ${problems.join('; ')}\n  run: node scripts/demo-vault.mjs --reset` : 'ok: a judge can use every scene')
  return problems.length === 0
}

async function reset() {
  const rk = process.env.DEMO_RECOVERY_PK
  if (!/^0x[0-9a-fA-F]{64}$/.test(rk || '')) throw new Error('set DEMO_RECOVERY_PK in .env to a fresh key that never signs anything (it only holds rescued test money)')
  const recovery = privateKeyToAddress(rk)
  const sentBefore = await retry('eth_getTransactionCount', () => pub.getTransactionCount({ address: recovery }))
  if (sentBefore !== 0) throw new Error(`recovery address ${recovery} has sent ${sentBefore} transaction(s), so its public key is on chain; use a fresh key`)
  const txLog = join(root, 'contracts/broadcast/deploy-aevum/44005/txs.json'), seedRun = join(root, 'contracts/broadcast/Seed.s.sol/44005/run-latest.json')
  const logged = existsSync(txLog) ? JSON.parse(readFileSync(txLog)).length : 0
  const old = JSON.parse(readFileSync(depFile))
  copyFileSync(md, md + '.bak')
  writeFileSync(depFile, JSON.stringify({ ...old, vault: '0x0000000000000000000000000000000000000000' }, null, 2) + '\n')
  const env = { ...process.env, GUARDIAN_PK_HASH: guardianKey(0), RECOVERY_ADDR: recovery }
  try { execFileSync(process.execPath, [join(root, 'scripts/deploy-aevum.mjs'), '--mock-token'], { env, stdio: 'inherit' }) }
  catch (e) { writeFileSync(depFile, JSON.stringify(old, null, 2) + '\n'); copyFileSync(md + '.bak', md); throw e } // put the old vault back
  const now = JSON.parse(readFileSync(depFile))
  copyFileSync(md + '.bak', md)
  rmSync(md + '.bak')
  const block = await retry('eth_blockNumber', () => pub.getBlockNumber())
  const sent = await retry('eth_getTransactionCount', () => pub.getTransactionCount({ address: recovery, blockNumber: block }))
  const tx = h => `[${h.slice(0, 8)}…${h.slice(-6)}](https://explorer-test.qday.info/tx/${h})`
  const names = { [getAddress(now.tUSD8)]: 'MockTUSD8', [getAddress(now.factory)]: 'HoldfastFactory', [getAddress(now.registry)]: 'PayeeBondRegistry' }
  const rows = [
    ...JSON.parse(readFileSync(seedRun)).transactions.filter(t => t.hash).map(t => [`Seed: ${t.transactionType === 'CREATE' ? `create ${t.contractName}` : `${t.contractName ?? names[getAddress(t.contractAddress)] ?? t.contractAddress}.${(t.function || 'transfer').split('(')[0]}`}`, t.hash]),
    ...(existsSync(txLog) ? JSON.parse(readFileSync(txLog)).slice(logged).map(t => [t.label, t.hash]) : []),
  ]
  appendFileSync(md, `\nDemo vault reset ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC: the app now uses ${now.vault} (was ${old.vault}, whose transactions above stay valid).\n` +
    `Its recovery address ${recovery} has never sent a transaction (eth_getTransactionCount = ${sent} at block ${block}), so its public key is not on chain and rescue() on this vault is Q-Day safe.\n\n` +
    `| Step | Tx |\n|---|---|\n${rows.map(([l, h]) => `| ${l} | ${tx(h)} |`).join('\n')}\n`)
  console.log(`\nnew demo vault ${now.vault}. Now: git add contracts/deployments.json app/src/deployments.json docs/deployment.md, commit, push; Pages rebuilds in about 2 minutes.`)
}

if (process.argv.includes('--reset')) await reset()
process.exitCode = (await check()) ? 0 : 1
