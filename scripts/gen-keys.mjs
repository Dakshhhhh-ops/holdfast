// Adds any missing demo keys to the root .env (gitignored). Prints addresses only, never keys.
// OWNER_RECOVERY_SEED is the owner's recovery code: the vault stores keccak256(s), s = keccak256(abi.encode(seed, 0)).
// Run: node scripts/gen-keys.mjs   (viem resolves from app/node_modules)
import { readFileSync, appendFileSync, existsSync } from 'node:fs'
import { createRequire } from 'node:module'

const req = createRequire(new URL('../app/package.json', import.meta.url))
const { generatePrivateKey, privateKeyToAddress } = req('viem/accounts')
const { keccak256, encodeAbiParameters } = req('viem')
const file = new URL('../.env', import.meta.url)
const text = existsSync(file) ? readFileSync(file, 'utf8') : ''
const has = k => new RegExp(`^${k}=0x[0-9a-fA-F]{64}\s*$`, 'm').test(text)
const KEYS = ['DEPLOYER_PK', 'RELAYER_PK', 'OWNER_PK', 'PHARMACY_PK', 'HAULAGE_PK', 'NORTHGATE_PK', 'GUARDIAN_SEED', 'OWNER_RECOVERY_SEED']
const add = KEYS.filter(k => !has(k))
if (add.length) appendFileSync(file, (text.endsWith('\n') || !text ? '' : '\n') + add.map(k => `${k}=${generatePrivateKey()}\n`).join(''))
const env = Object.fromEntries(readFileSync(file, 'utf8').split(/\r?\n/).map(l => l.split('=')).filter(p => p.length === 2))
console.log(add.length ? `added ${add.join(', ')}` : 'all keys present')
for (const k of KEYS.filter(k => k.endsWith('_PK'))) console.log(k.replace('_PK', '').toLowerCase().padEnd(10), privateKeyToAddress(env[k]))
console.log('owner recovery hash', keccak256(keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [env.OWNER_RECOVERY_SEED, 0n]))))
