// The hosted demo shares its owner key and guardian seed on purpose (test money only), so any visitor can freeze it,
// rescue it to the recovery address, spend it, or use up the guardian's shared keys. This checks it, and resets it.
//
//   node scripts/demo-vault.mjs            check the live demo vault; exit 1 if a judge would hit a broken demo
//   node scripts/demo-vault.mjs --reset    make a fresh demo vault (same token, registry, payees, keys) and point the app at it
//
// --reset reuses deploy-aevum.mjs: with the vault cleared from contracts/deployments.json, its Seed step makes only a
// new vault (payees are already registered), sets the guardian to key #0 of the shared seed, deposits 2.5 MockTUSD8,
// tops up the owner and grants the bill-pay agent a session. docs/deployment.md keeps the original record plus one line.
// Then commit and push contracts/deployments.json, app/src/deployments.json and docs/deployment.md; Pages rebuilds.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, appendFileSync, copyFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = fileURLToPath(new URL('../', import.meta.url))
const { createPublicClient, http, parseAbi, keccak256, formatUnits, getAddress } = createRequire(join(root, 'app/package.json'))('viem')
const { genKeypair } = await import(new URL('../app/src/lamport.js', import.meta.url))
process.loadEnvFile(join(root, '.env'))

const depFile = join(root, 'contracts/deployments.json'), appDep = join(root, 'app/src/deployments.json'), md = join(root, 'docs/deployment.md')
const rpc = process.env.RPC_URL || 'https://rpc-test.qday.info'
const pub = createPublicClient({ transport: http(rpc, { timeout: 60_000, retryCount: 2 }) })
const vaultAbi = parseAbi(['function frozen() view returns (bool)', 'function owner() view returns (address)', 'function held() view returns (uint256)', 'function guardianPkHash() view returns (bytes32)'])
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)'])
const MIN_FREE = 500_000n // 0.50 tUSD8: enough for every scene in the Try it tab

// key #0 of the shared seed, then each rotation; the app walks forward up to 64 keys (app/src/lamport.js seedFor)
const guardianKeys = (n = 66) => { const out = []; let s = process.env.GUARDIAN_SEED; for (let i = 0; i < n; i++) { out.push(genKeypair(s).pkHash.toLowerCase()); s = keccak256(s) } return out }

async function check() {
  const d = JSON.parse(readFileSync(appDep))
  const v = { address: d.vault, abi: vaultAbi }
  // one read at a time, each retried: the Aevum RPC drops parallel requests often
  const read = async q => { for (let i = 1; ; i++) try { return await pub.readContract(q) } catch (e) { if (i >= 8) throw new Error(`RPC ${rpc} did not answer ${q.functionName} after 8 tries: ${e.shortMessage || e.message}`) } }
  const frozen = await read({ ...v, functionName: 'frozen' }), owner = await read({ ...v, functionName: 'owner' })
  const held = await read({ ...v, functionName: 'held' }), gk = await read({ ...v, functionName: 'guardianPkHash' })
  const bal = await read({ address: d.tUSD8, abi: erc20, functionName: 'balanceOf', args: [d.vault] })
  const k = guardianKeys().indexOf(gk.toLowerCase())
  const problems = [
    frozen && 'frozen (a guardian cancel-all froze it)',
    getAddress(owner) !== getAddress(d.owner) && `owner changed to ${owner} (an owner recovery ran)`,
    bal - held < MIN_FREE && `only ${formatUnits(bal - held, 6)} tUSD8 free (rescued or spent)`,
    /^0x0+$/.test(gk) ? 'no guardian set' : k < 0 ? 'guardian is not a shared-seed key (someone set their own)' : k > 60 && `guardian is on shared key #${k}; a fresh browser walks only to #64`,
  ].filter(Boolean)
  console.log(`demo vault ${d.vault}: balance ${formatUnits(bal, 6)}, held ${formatUnits(held, 6)}, frozen ${frozen}, guardian key #${k}`)
  console.log(problems.length ? `NEEDS RESET: ${problems.join('; ')}\n  run: node scripts/demo-vault.mjs --reset` : 'ok: a judge can use every scene')
  return problems.length === 0
}

async function reset() {
  const old = JSON.parse(readFileSync(depFile))
  copyFileSync(md, md + '.bak')
  writeFileSync(depFile, JSON.stringify({ ...old, vault: '0x0000000000000000000000000000000000000000' }, null, 2) + '\n')
  const env = { ...process.env, GUARDIAN_PK_HASH: guardianKeys(1)[0] }
  try { execFileSync(process.execPath, [join(root, 'scripts/deploy-aevum.mjs'), '--mock-token'], { env, stdio: 'inherit' }) }
  catch (e) { writeFileSync(depFile, JSON.stringify(old, null, 2) + '\n'); copyFileSync(md + '.bak', md); throw e } // put the old vault back
  const now = JSON.parse(readFileSync(depFile))
  copyFileSync(md + '.bak', md)
  rmSync(md + '.bak')
  appendFileSync(md, `\nDemo vault reset ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC: the app now uses ${now.vault} (was ${old.vault}, whose transactions above stay valid).\n`)
  console.log(`\nnew demo vault ${now.vault}. Now: git add contracts/deployments.json app/src/deployments.json docs/deployment.md, commit, push; Pages rebuilds in about 2 minutes.`)
}

if (process.argv.includes('--reset')) await reset()
process.exitCode = (await check()) ? 0 : 1
