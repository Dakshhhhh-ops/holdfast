// One command from a funded deployer to a live Aevum demo:
//   preflight -> forge Deploy -> gas + demo money from the deployer -> forge Seed -> deployments.mjs
//   -> agent grant-session + register-identity -> summary table (also written to docs/deployment.md).
// Re-running skips whatever is already done (checked against the deployments file and on-chain reads).
//
//   node scripts/deploy-aevum.mjs             live: chain 44005, keys from the root .env, AGENT_PK from agent/.env
//   node scripts/deploy-aevum.mjs --small     same, on about 1.4 tUSD8 + 0.35 tQDAY: smaller bonds, deposit and demo
//                                             buttons. Every scene still works once; video retakes use up the pharmacy bond.
//   node scripts/deploy-aevum.mjs --dry-run   same flow on a fresh local anvil with throwaway keys and a mock token
//                                             treated as the real one; checks preflight refusal and a no-op re-run.
//                                             Add --small to dry-run the small budget.
//   node scripts/deploy-aevum.mjs --mock-token  Deploy also creates our own MockTUSD8 (public mint) on Aevum and mints the
//                                             bonds, deposit and owner money, so only tQDAY is needed. For when the tUSD8
//                                             faucet is out of reach; docs/deployment.md says which token was used.
// Needs Foundry, contracts/lib (forge install) and agent/node_modules (cd agent && npm install).
import { spawn, execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, appendFileSync, mkdirSync, existsSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = fileURLToPath(new URL('../', import.meta.url))
const DRY = process.argv.includes('--dry-run')
const SMALL = process.argv.includes('--small')
const MOCK = process.argv.includes('--mock-token')
// Small budget. Bonds still cover the assistant's demo invoices (pharmacy 0.18, haulage 0.30); Northgate's bond stays
// under its 0.05 demo payment so that payment is held. Env values set by hand still win.
if (SMALL) {
  for (const [k, v] of Object.entries({ PHARMACY_BOND: '200000', HAULAGE_BOND: '300000', NORTHGATE_BOND: '40000', DEPOSIT: '800000', OWNER_DEMO: '0.05', GAS_DROP: '2000000000000000' })) process.env[k] ??= v
  process.env.DEMO_AMOUNTS ??= JSON.stringify({ add: 0.05, scam: 0.05, pharmacy: 0.02, northgate: 0.05, drain: 0.01 })
}
const agentDir = join(root, 'agent')
if (!existsSync(join(agentDir, 'node_modules/viem'))) { console.error('Missing agent/node_modules: run  cd agent && npm install'); process.exit(1) }
const req = createRequire(join(agentDir, 'package.json'))
const { createPublicClient, createWalletClient, http, defineChain, parseUnits, parseEther, formatUnits, formatEther, parseAbi, isAddress, getAddress, keccak256, encodeAbiParameters } = req('viem')
const { privateKeyToAccount, privateKeyToAddress, generatePrivateKey } = req('viem/accounts')

const exe = n => { const p = join(homedir(), '.foundry', 'bin', n + (process.platform === 'win32' ? '.exe' : '')); return existsSync(p) ? p : n }
const QDAY_IDENTITY = '0xF45E7f39Caba1d2055f613970575a7e7069636Be' // ERC-8004 IdentityRegistry on Aevum (register-identity.mjs uses it too)
const REAL_TUSD8 = '0x456569838f1d43009A91ebA4263147Afd7233483'
const KEYS = ['DEPLOYER_PK', 'RELAYER_PK', 'OWNER_PK', 'PHARMACY_PK', 'HAULAGE_PK', 'NORTHGATE_PK', 'GUARDIAN_SEED', 'OWNER_RECOVERY_SEED']
const U = v => parseUnits(String(v), 6)
const erc20 = parseAbi(['function balanceOf(address) view returns (uint256)', 'function transfer(address,uint256) returns (bool)', 'function mint(address,uint256)'])
const regAbi = parseAbi(['function idOf(address) view returns (uint256)', 'function agentOf(address) view returns (bool linked, uint256 agentId, bool live)'])
const vaultAbi = parseAbi(['function sessions(address) view returns (uint256 budget, uint256 spent, uint256 expiry, uint256 epoch, bool active, uint256 start)', 'function recallWindow() view returns (uint256)'])
const idAbi = parseAbi(['function getAgentWallet(uint256) view returns (address)'])

// Budget in tUSD8 (same env overrides as Seed.s.sol). Seed sends each payee its bond and deposits into the vault;
// OWNER_DEMO is what the owner wallet needs for the app's "Add $1.00 test money" step.
const BONDS = { pharmacy: BigInt(process.env.PHARMACY_BOND || 500_000), haulage: BigInt(process.env.HAULAGE_BOND || 500_000), northgate: BigInt(process.env.NORTHGATE_BOND || 200_000) } // 6-decimal units, like Seed
const DEPOSIT = BigInt(process.env.DEPOSIT || 2_500_000)
const OWNER_DEMO = U(process.env.OWNER_DEMO || '1.0')
// tQDAY each account is topped up to. Deploy + Seed cost well under 0.05 at Aevum's 1 gwei.
const [g1, g2] = SMALL ? ['0.1', '0.02'] : ['0.3', '0.05']
// the owner pays createVault, the deposit and scene 3 itself, so it keeps 0.05 even on the small budget
const GAS = { relayer: parseEther(g1), owner: parseEther('0.05'), pharmacy: parseEther(g2), haulage: parseEther(g2), northgate: parseEther(g2), agent: parseEther(g2) }
const DEPLOY_GAS_RESERVE = parseEther(SMALL ? '0.1' : '0.05') // forge reserves gas limit x price per tx up front, so keep headroom

class Missing extends Error {}

async function deploy(cfg) {
  const { chainId, rpc, explorer, env, depFile, appDep, txLog } = cfg
  const chain = defineChain({ id: chainId, name: 'Aevum', nativeCurrency: { name: 'tQDAY', symbol: 'tQDAY', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } })
  const pub = createPublicClient({ chain, transport: http(rpc, { timeout: 60_000, retryCount: 5 }) })
  const deployer = privateKeyToAccount(env.DEPLOYER_PK)
  const addr = { deployer: deployer.address, relayer: privateKeyToAddress(env.RELAYER_PK), owner: privateKeyToAddress(env.OWNER_PK), pharmacy: privateKeyToAddress(env.PHARMACY_PK), haulage: privateKeyToAddress(env.HAULAGE_PK), northgate: privateKeyToAddress(env.NORTHGATE_PK), agent: privateKeyToAddress(env.AGENT_PK) }
  mkdirSync(dirname(txLog), { recursive: true })
  const txs = existsSync(txLog) ? JSON.parse(readFileSync(txLog)) : []
  let sent = 0
  const hasCode = async a => !!a && isAddress(a) && !/^0x0+$/.test(a) && (await pub.getCode({ address: a }) ?? '0x') !== '0x'
  const readDep = () => { try { const d = JSON.parse(readFileSync(depFile)); return d.chainId === chainId ? d : null } catch { return null } }

  // ---- preflight
  const got = await pub.getChainId()
  if (got !== chainId) throw new Missing(`RPC ${rpc} is chain ${got}, expected ${chainId}`)
  let d = readDep()
  const deployed = d && await hasCode(d.registry) && await hasCode(d.factory)
  if (deployed && !!d.mockToken !== MOCK) throw new Missing(`${depFile} is a ${d.mockToken ? 'MockTUSD8' : 'real tUSD8'} deployment; run ${d.mockToken ? 'with' : 'without'} --mock-token, or move that file aside to deploy again`)
  // mock: Deploy.s.sol creates the token, so before the deploy there is nothing to check or hold
  let tusd8 = MOCK ? (deployed ? getAddress(d.tUSD8) : null) : getAddress(env.TUSD8)
  if (tusd8 && !(await hasCode(tusd8))) throw new Missing(`tUSD8 ${tusd8} has no code on chain ${chainId}`)
  const registered = async () => { for (const p of ['pharmacy', 'haulage', 'northgate']) if (await pub.readContract({ address: d.registry, abi: regAbi, functionName: 'idOf', args: [addr[p]] }) === 0n) return false; return true }
  const seeded = deployed && await hasCode(d.vault) && await registered()
  const bal = async a => tusd8 ? pub.readContract({ address: tusd8, abi: erc20, functionName: 'balanceOf', args: [a] }) : 0n
  const ownerBal = await bal(addr.owner)
  const needUsd = MOCK ? 0n : (seeded ? 0n : BONDS.pharmacy + BONDS.haulage + BONDS.northgate + DEPOSIT) + (ownerBal < OWNER_DEMO ? OWNER_DEMO - ownerBal : 0n)
  const gasTopups = {}
  for (const [k, want] of Object.entries(GAS)) { const b = await pub.getBalance({ address: addr[k] }); if (b < want / 2n) gasTopups[k] = want - b } // below half only, so re-runs don't refill spent gas
  const needGas = Object.values(gasTopups).reduce((a, b) => a + b, 0n) + (seeded ? 0n : DEPLOY_GAS_RESERVE)
  const [haveGas, haveUsd] = [await pub.getBalance({ address: addr.deployer }), await bal(addr.deployer)]
  console.log(`\ntUSD8 budget: bonds ${formatUnits(BONDS.pharmacy, 6)} + ${formatUnits(BONDS.haulage, 6)} + ${formatUnits(BONDS.northgate, 6)}, vault deposit ${formatUnits(DEPOSIT, 6)}, owner demo money ${formatUnits(OWNER_DEMO, 6)}` +
    ` = ${formatUnits(BONDS.pharmacy + BONDS.haulage + BONDS.northgate + DEPOSIT + OWNER_DEMO, 6)} tUSD8 (faucet gives 5). Still needed now: ${formatUnits(needUsd, 6)}`)
  console.log(`tQDAY: top-ups ${Object.entries(gasTopups).map(([k, v]) => `${k} ${formatEther(v)}`).join(', ') || 'none'}${seeded ? '' : `, + ${formatEther(DEPLOY_GAS_RESERVE)} for deploy gas`} = ${formatEther(needGas)}`)
  console.log(`deployer ${addr.deployer} holds ${formatEther(haveGas)} tQDAY, ${formatUnits(haveUsd, 6)} tUSD8`)
  const missing = []
  if (haveGas < needGas) missing.push(`${formatEther(needGas - haveGas)} more tQDAY (faucet: https://faucet.qday.info/en)`)
  if (haveUsd < needUsd) missing.push(`${formatUnits(needUsd - haveUsd, 6)} more tUSD8 (Discord #faucet /faucet)`)
  if (missing.length) throw new Missing(`deployer ${addr.deployer} needs ${missing.join(' and ')}`)
  console.log('preflight ok\n')

  // the vault commits to keccak256(s0), s0 = keccak256(abi.encode(OWNER_RECOVERY_SEED, 0)); the seed itself stays out of forge
  const ownerRecoveryHash = keccak256(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [env.OWNER_RECOVERY_SEED, 0n])))
  const forgeEnv = { ...process.env, ...env, OWNER_RECOVERY_SEED: '', OWNER_RECOVERY_HASH: ownerRecoveryHash, TUSD8: tusd8 ?? '0x0000000000000000000000000000000000000000', DEPLOYMENTS_FILE: './' + depFile.split(/[\\/]/).pop() }
  const forge = script => {
    const run = extra => execFileSync(exe('forge'), ['script', script, '--rpc-url', rpc, '--broadcast', '--legacy', '--slow', '--rpc-timeout', '120', '--fork-retries', '10', '--timeout', '600', ...extra], { cwd: join(root, 'contracts'), env: forgeEnv, stdio: ['ignore', 'ignore', 'pipe'] })
    try { run([]) } catch (e) {
      const err = String(e.stderr ?? ''); process.stderr.write(err)
      // an RPC timeout mid-broadcast leaves run-latest.json unfinished; each simulation rewrites the deployments file, so start over
      if (!/unfinished operations/.test(err)) throw e
      console.log('  previous broadcast was cut off: starting it fresh'); run(['--start-fresh'])
    }
  }
  const wallet = createWalletClient({ account: deployer, chain, transport: http(rpc, { timeout: 60_000, retryCount: 5 }) })
  const send = async (label, tx) => {
    const hash = tx.abi ? await wallet.writeContract({ ...tx, type: 'legacy' }) : await wallet.sendTransaction({ ...tx, type: 'legacy' })
    const rc = await pub.waitForTransactionReceipt({ hash })
    if (rc.status !== 'success') throw new Error(`${label} reverted: ${hash}`)
    txs.push({ label, hash }); sent++
    writeFileSync(txLog, JSON.stringify(txs, null, 2) + '\n')
    console.log(`  ${label}  ${hash}`)
  }

  // ---- 1. Deploy
  if (deployed) console.log('1. Deploy: skip, registry and factory already on chain')
  else { console.log('1. Deploy'); forge('script/Deploy.s.sol:Deploy'); sent++; d = readDep(); tusd8 = getAddress(d.tUSD8) }

  // ---- 2. gas to every account that sends its own transactions, demo money to the owner
  console.log('2. Distribute')
  for (const [k, v] of Object.entries(gasTopups)) await send(`${formatEther(v)} tQDAY gas -> ${k}`, { to: addr[k], value: v })
  const ownerTop = OWNER_DEMO - await bal(addr.owner)
  if (ownerTop > 0n) await send(`${formatUnits(ownerTop, 6)} ${MOCK ? 'MockTUSD8 minted' : 'tUSD8'} demo money -> owner`, { address: tusd8, abi: erc20, functionName: MOCK ? 'mint' : 'transfer', args: [addr.owner, ownerTop] })

  // ---- 3. Seed: bonds from the deployer, payee registration, ERC-8004 identity + linkAgent, vault + deposit
  if (seeded) console.log('3. Seed: skip, vault exists and all three payees are registered')
  else {
    if (d.vault && !/^0x0+$/.test(d.vault)) throw new Error(`${depFile} has vault ${d.vault} but payees are not all registered: finish by hand (Seed would create a second vault)`)
    console.log('3. Seed'); forge('script/Seed.s.sol:Seed'); sent++; d = readDep()
  }
  for (const p of ['pharmacy', 'haulage', 'northgate']) {
    const [linked, agentId] = await pub.readContract({ address: d.registry, abi: regAbi, functionName: 'agentOf', args: [addr[p]] })
    if (!linked) console.log(`  warning: ${p} has no ERC-8004 link (Seed skips it if registry.identity is 0x0)`)
    else d[`${p}AgentId`] = agentId
  }

  // ---- 4. app/src deployments file + ABIs, with the agent's session key prefilled
  console.log('4. deployments.mjs')
  execFileSync(process.execPath, [join(root, 'scripts/deployments.mjs'), depFile.slice(root.length).replaceAll('\\', '/'), appDep.slice(root.length).replaceAll('\\', '/')],
    { env: { ...process.env, RPC_URL: rpc, EXPLORER_URL: explorer, AGENT_ADDRESS: addr.agent }, stdio: 'inherit' })

  // ---- 5. agent: session grant + ERC-8004 identity for the agent key
  const agentEnv = { ...process.env, OWNER_PK: env.OWNER_PK, AGENT_PK: env.AGENT_PK, RPC_URL: rpc, CHAIN_ID: String(chainId), DEPLOYMENTS: appDep }
  const run = (f, ...a) => execFileSync(process.execPath, [f, ...a], { cwd: agentDir, env: agentEnv, encoding: 'utf8' })
  const s = await pub.readContract({ address: d.vault, abi: vaultAbi, functionName: 'sessions', args: [addr.agent] })
  if (s[4] && s[2] > BigInt(Math.floor(Date.now() / 1000) + 3600)) console.log(`5a. grant-session: skip, session active until ${new Date(Number(s[2]) * 1000).toISOString()}`)
  else {
    console.log('5a. grant-session')
    const out = run('grant-session.mjs'); process.stdout.write(out.replace(/^/gm, '  '))
    const h = out.match(/0x[0-9a-f]{64}/i)?.[0]
    if (!h || !/: success/.test(out)) throw new Error('grant-session did not report a successful tx')
    txs.push({ label: `grantSession(agent ${addr.agent}, budget 1.0, 24h, instant payees: Kestrel Pharmacy, Kestrel Haulage)`, hash: h }); sent++
    writeFileSync(txLog, JSON.stringify(txs, null, 2) + '\n')
  }
  // a fresh grant only works after the vault's recall window (the guardian can cancel a thief's grant in that wait)
  const [s1, win] = await Promise.all([pub.readContract({ address: d.vault, abi: vaultAbi, functionName: 'sessions', args: [addr.agent] }), pub.readContract({ address: d.vault, abi: vaultAbi, functionName: 'recallWindow' })])
  const sessionNote = `The agent session starts ${new Date(Number(s1[5]) * 1000).toISOString().slice(0, 16).replace('T', ' ')} UTC, recallWindow (${win}s) after the grant; agent/index.mjs waits until then.`
  console.log(`  ${sessionNote}`)
  const idFile = join(agentDir, 'out/identity.json')
  let ident = null
  try { ident = JSON.parse(readFileSync(idFile)) } catch {}
  const identityOk = ident && ident.owner === addr.agent && await pub.readContract({ address: QDAY_IDENTITY, abi: idAbi, functionName: 'getAgentWallet', args: [BigInt(ident.agentId)] }).then(w => w === addr.agent, () => false)
  if (identityOk) console.log(`5b. register-identity: skip, agentId ${ident.agentId} already points at the agent key`)
  else {
    console.log('5b. register-identity')
    process.stdout.write(run('register-identity.mjs').replace(/^/gm, '  '))
    ident = JSON.parse(readFileSync(idFile))
    txs.push({ label: `ERC-8004 register (agent, agentId ${ident.agentId})`, hash: ident.txHash }); sent++
    writeFileSync(txLog, JSON.stringify(txs, null, 2) + '\n')
  }

  // ---- 6. summary
  const forgeTxs = s => { try { return JSON.parse(readFileSync(join(root, `contracts/broadcast/${s}/${chainId}/run-latest.json`))).transactions } catch { return [] } }
  const forgeRows = s => forgeTxs(s).filter(t => t.hash).map(t => ({ label: `${s.split('.')[0]}: ${t.transactionType === 'CREATE' ? `create ${t.contractName}` : `${t.contractName ?? short(t.contractAddress)}.${(t.function || 'transfer').split('(')[0]}`} from ${short(t.transaction.from)}`, hash: t.hash }))
  const link = (kind, v) => explorer ? `[${kind === 'tx' ? short(v) : v}](${explorer}/${kind}/${v})` : v
  const contracts = [['tUSD8', d.tUSD8], ['PayeeBondRegistry', d.registry], ['HoldfastFactory', d.factory], ['HoldfastVault (demo owner)', d.vault], ['ERC-8004 IdentityRegistry (QDay)', d.identity]]
  const accounts = [['Owner (vault signer)', addr.owner], ['Recovery address', d.recoveryAddress], ['Relayer', addr.relayer], ['Bill-pay agent session key', addr.agent],
    ...['pharmacy', 'haulage', 'northgate'].map((p, i) => [`${['Kestrel Pharmacy', 'Kestrel Haulage', 'Northgate Supply Co'][i]}${d[`${p}AgentId`] !== undefined ? ` (ERC-8004 agentId ${d[`${p}AgentId`]})` : ''}`, addr[p]]),
    [`Bill-pay agent ERC-8004 agentId ${ident.agentId}`, ident.agentWallet]]
  const allTxs = [...forgeRows('Deploy.s.sol'), ...txs.filter(t => t.label.includes('->')), ...forgeRows('Seed.s.sol'), ...txs.filter(t => !t.label.includes('->'))]
  const md = `# Aevum deployment\n\nWritten by \`node scripts/deploy-aevum.mjs\` on ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. Chain ${chainId}${explorer ? `, explorer ${explorer}` : ''}. Token: ${d.mockToken ? 'MockTUSD8' : 'real tUSD8'}.\n\n` +
    `## Contracts\n\n| Contract | Address |\n|---|---|\n${contracts.map(([n, a]) => `| ${n} | ${link('address', a)} |`).join('\n')}\n\n` +
    `## Accounts\n\n| Role | Address |\n|---|---|\n${accounts.map(([n, a]) => `| ${n} | ${link('address', a)} |`).join('\n')}\n\n` +
    `## Setup transactions\n\n| Step | Tx |\n|---|---|\n${allTxs.map(t => `| ${t.label} | ${link('tx', t.hash)} |`).join('\n')}\n\n` +
    `${sessionNote}\n\nDemo-beat transactions come from the app's proof strip and \`agent/out/log.jsonl\`; copy them into the README's proof table.\n`
  writeFileSync(cfg.mdFile, md)
  console.log(`\n${md}\nwrote ${cfg.mdFile.slice(root.length)}; ${sent} step(s) sent transactions this run`)
  return sent
}
const short = a => a ? `${a.slice(0, 8)}…${a.slice(-6)}` : ''

// ---- live
async function live() {
  for (const f of ['agent/.env', '.env']) try { process.loadEnvFile(join(root, f)) } catch {}
  const env = process.env
  const miss = KEYS.filter(k => !/^0x[0-9a-fA-F]{64}$/.test(env[k] || ''))
  if (miss.length) throw new Missing(`root .env lacks ${miss.join(', ')}: run  node scripts/gen-keys.mjs`)
  if (!existsSync(join(root, 'contracts/lib/forge-std'))) throw new Missing('contracts/lib is empty: run  cd contracts && forge install foundry-rs/forge-std OpenZeppelin/openzeppelin-contracts@v5.1.0 --no-git')
  if (!env.AGENT_PK) { env.AGENT_PK = generatePrivateKey(); appendFileSync(join(agentDir, '.env'), `\nAGENT_PK=${env.AGENT_PK}\n`); console.log('created AGENT_PK in agent/.env') }
  if (!MOCK && (!env.TUSD8 || /^0x0+$/.test(env.TUSD8))) env.TUSD8 = REAL_TUSD8
  const rpc = env.RPC_URL || 'https://rpc-test.qday.info'
  await deploy({ chainId: 44005, rpc, explorer: env.EXPLORER_URL || 'https://explorer-test.qday.info', env, depFile: join(root, 'contracts/deployments.json'), appDep: join(root, 'app/src/deployments.json'),
    txLog: join(root, 'contracts/broadcast/deploy-aevum/44005/txs.json'), mdFile: join(root, 'docs/deployment.md') })
}

// ---- dry run: fresh anvil on :8546, throwaway keys, a MockTUSD8 passed in as TUSD8 so Seed takes the real-token
// path (transfers, not mints), MockIdentity8004 code placed at QDay's registry address so register-identity runs unchanged.
async function dryRun() {
  const port = 8546, rpc = `http://127.0.0.1:${port}`
  const anvil = spawn(exe('anvil'), ['--port', String(port), '--hardfork', 'shanghai', '--silent', '--gas-price', '1000000000', '--base-fee', '0'], { stdio: 'ignore' }) // Aevum's measured eth_gasPrice is 1 gwei
  process.on('exit', () => anvil.kill())
  const idFile = join(agentDir, 'out/identity.json'), idBackup = existsSync(idFile) ? readFileSync(idFile) : null, hadOut = existsSync(join(agentDir, 'out'))
  const outDir = join(root, 'contracts/broadcast/deploy-aevum/31337')
  try {
    const raw = (m, p = []) => fetch(rpc, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: m, params: p }) }).then(r => r.json())
    for (let i = 0; !(await raw('eth_chainId').catch(() => ({}))).result; i++) { if (i > 100) throw new Error('anvil did not start'); await new Promise(r => setTimeout(r, 200)) }
    const env = Object.fromEntries([...KEYS, 'AGENT_PK'].map(k => [k, generatePrivateKey()]))
    execFileSync(exe('forge'), ['build'], { cwd: join(root, 'contracts'), stdio: ['ignore', 'ignore', 'inherit'] })
    const art = n => JSON.parse(readFileSync(join(root, `contracts/out/${n}.sol/${n}.json`)))
    const chain = defineChain({ id: 31337, name: 'anvil', nativeCurrency: { name: 'ETH', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } })
    const pub = createPublicClient({ chain, transport: http(rpc, { timeout: 60_000, retryCount: 5 }) })
    const minter = privateKeyToAccount(generatePrivateKey())
    await raw('anvil_setBalance', [minter.address, '0x' + parseEther('10').toString(16)])
    const w = createWalletClient({ account: minter, chain, transport: http(rpc, { timeout: 60_000, retryCount: 5 }) })
    const mock = art('MockTUSD8')
    const tusd8 = MOCK ? undefined : (await pub.waitForTransactionReceipt({ hash: await w.deployContract({ abi: mock.abi, bytecode: mock.bytecode.object }) })).contractAddress
    await raw('anvil_setCode', [QDAY_IDENTITY, art('MockIdentity8004').deployedBytecode.object])
    rmSync(outDir, { recursive: true, force: true }); mkdirSync(outDir, { recursive: true })
    const cfg = { chainId: 31337, rpc, explorer: '', env: { ...env, TUSD8: tusd8, IDENTITY: QDAY_IDENTITY }, depFile: join(root, 'contracts/deployments.anvil.json'),
      appDep: join(root, 'app/src/deployments.anvil.json'), txLog: join(outDir, 'txs.json'), mdFile: join(outDir, 'deployment.md') }

    console.log('=== dry run 1: unfunded deployer, preflight must refuse')
    try { await deploy(cfg); throw new Error('preflight did not refuse an unfunded deployer') }
    catch (e) { if (!(e instanceof Missing)) throw e; console.log(`refused as expected: ${e.message}`) }

    const [fundQ, fundU] = SMALL ? ['0.35', MOCK ? '0' : '1.4'] : ['1', MOCK ? '0' : '5']
    console.log(`\n=== dry run 2: fund ${fundU} tUSD8 and ${fundQ} tQDAY${SMALL ? ' (small budget)' : ' (what a faucet gives)'}, full flow`)
    const dep = privateKeyToAddress(env.DEPLOYER_PK)
    await raw('anvil_setBalance', [dep, '0x' + parseEther(fundQ).toString(16)])
    if (!MOCK) await pub.waitForTransactionReceipt({ hash: await w.writeContract({ address: tusd8, abi: erc20, functionName: 'mint', args: [dep, U(fundU)] }) })
    const first = await deploy(cfg)
    if (first < 5) throw new Error(`expected a full run, only ${first} steps sent`)

    console.log('\n=== dry run 3: re-run, every step must skip')
    const again = await deploy(cfg)
    if (again !== 0) throw new Error(`re-run sent ${again} step(s); expected 0`)
    const fin = JSON.parse(readFileSync(cfg.depFile))
    if (fin.mockToken !== MOCK) throw new Error(`deployments says mockToken ${fin.mockToken}, expected ${MOCK}`)
    const v = await pub.readContract({ address: fin.tUSD8, abi: erc20, functionName: 'balanceOf', args: [fin.vault] })
    if (v !== DEPOSIT) throw new Error(`vault holds ${v}, expected ${DEPOSIT}`)
    console.log(`\nDRY RUN PASSED: preflight refusal, full deploy, idempotent re-run. Vault holds ${formatUnits(v, 6)} tUSD8. Summary at ${cfg.mdFile.slice(root.length)}`)
  } finally {
    if (idBackup) writeFileSync(idFile, idBackup) // don't leave the anvil agentId in agent/out
    else rmSync(hadOut ? idFile : join(agentDir, 'out'), { recursive: true, force: true })
    anvil.kill()
  }
}

try { await (DRY ? dryRun() : live()) }
catch (e) {
  console.error(e instanceof Missing ? `\nNot ready: ${e.message}` : `\nFAILED: ${e.message}`)
  process.exitCode = 1
}
