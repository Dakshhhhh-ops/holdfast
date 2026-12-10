# Aevum deployment

Written by `node scripts/deploy-aevum.mjs` on 2026-12-10 11:58 UTC. Chain 44005, explorer https://explorer-test.qday.info. Token: MockTUSD8.

## Contracts

| Contract | Address |
|---|---|
| MockTUSD8 (our test tUSD8, public mint) | [0x0b784B0795e5CFa47cE575de75A6eB3Dbd5F6359](https://explorer-test.qday.info/address/0x0b784B0795e5CFa47cE575de75A6eB3Dbd5F6359) |
| PayeeBondRegistry | [0xbB5bfD832886b6CB9B14011273f84AFbEC8DC499](https://explorer-test.qday.info/address/0xbB5bfD832886b6CB9B14011273f84AFbEC8DC499) |
| HoldfastFactory | [0xD9B231C69aE5B6eF377Fcb094B3BE8bdE5222c13](https://explorer-test.qday.info/address/0xD9B231C69aE5B6eF377Fcb094B3BE8bdE5222c13) |
| HoldfastVault (demo owner) | [0xF8597B6B1Fdf197678E8104f18079EAB12eB55ED](https://explorer-test.qday.info/address/0xF8597B6B1Fdf197678E8104f18079EAB12eB55ED) |
| ERC-8004 IdentityRegistry (QDay) | [0xF45E7f39Caba1d2055f613970575a7e7069636Be](https://explorer-test.qday.info/address/0xF45E7f39Caba1d2055f613970575a7e7069636Be) |

## Accounts

| Role | Address |
|---|---|
| Owner (vault signer) | [0xCa28F662F18115F428fADA45Edd3E178164D7751](https://explorer-test.qday.info/address/0xCa28F662F18115F428fADA45Edd3E178164D7751) |
| Recovery address | [0x2BE911a2bDf67f982b8b226E401788FAB28fcabe](https://explorer-test.qday.info/address/0x2BE911a2bDf67f982b8b226E401788FAB28fcabe) |
| Relayer | [0x6FCeF4830900928fF65E6Fd962998D3Ca2cEB19E](https://explorer-test.qday.info/address/0x6FCeF4830900928fF65E6Fd962998D3Ca2cEB19E) |
| Bill-pay agent session key | [0x41D4ECC91284a535C8d028c8340CB412b8A4218E](https://explorer-test.qday.info/address/0x41D4ECC91284a535C8d028c8340CB412b8A4218E) |
| Kestrel Pharmacy (ERC-8004 agentId 1873) | [0x56e9cc0A43367459C4117338d25a59b8f2cDC55D](https://explorer-test.qday.info/address/0x56e9cc0A43367459C4117338d25a59b8f2cDC55D) |
| Kestrel Haulage (ERC-8004 agentId 1874) | [0x96f6f437c72Dd5d3c0C841F3473917Aa534D6343](https://explorer-test.qday.info/address/0x96f6f437c72Dd5d3c0C841F3473917Aa534D6343) |
| Northgate Supply Co (ERC-8004 agentId 1875) | [0xFF267b737cAf1058918195df8b1e975BCc7694E3](https://explorer-test.qday.info/address/0xFF267b737cAf1058918195df8b1e975BCc7694E3) |
| Bill-pay agent ERC-8004 agentId 1876 | [0x41D4ECC91284a535C8d028c8340CB412b8A4218E](https://explorer-test.qday.info/address/0x41D4ECC91284a535C8d028c8340CB412b8A4218E) |

## Setup transactions

| Step | Tx |
|---|---|
| Deploy: create MockTUSD8 from 0x2be911…8fcabe | [0xa8b268…5166c8](https://explorer-test.qday.info/tx/0xa8b26853da777a31b6dee26fcdd8b8d08baa251d10264f2436e80cc9b95166c8) |
| Deploy: create PayeeBondRegistry from 0x2be911…8fcabe | [0xb9931a…902ce7](https://explorer-test.qday.info/tx/0xb9931ab227230a57a18426900cfcb38fd615ae1771344d202e03e7662f902ce7) |
| Deploy: create HoldfastFactory from 0x2be911…8fcabe | [0xf67959…4e5f6c](https://explorer-test.qday.info/tx/0xf67959bba7f60ed57106dfffd4d1a916035a40a653804975bb66f03ff44e5f6c) |
| 0.05 tQDAY gas -> owner | [0xdc69c8…5debf6](https://explorer-test.qday.info/tx/0xdc69c835321a3fb9593e822348b80be644f3ba4ebbf677e3f8b01a6efe5debf6) |
| 0.05 tQDAY gas -> pharmacy | [0x62c961…0b2458](https://explorer-test.qday.info/tx/0x62c961c4b32e670c68c45cb28281ba6901b153e4e6370e09471ed465cb0b2458) |
| 0.05 tQDAY gas -> northgate | [0x5e90bc…a4991c](https://explorer-test.qday.info/tx/0x5e90bcebfc02311337e789badccea420729eca025cda657b7a7114dcfda4991c) |
| 0.05 tQDAY gas -> agent | [0x6e7da1…e0c086](https://explorer-test.qday.info/tx/0x6e7da1f09e9ee5627aa0581013dc090f771d6bf259e8f2e5405900a6dde0c086) |
| 1 MockTUSD8 minted demo money -> owner | [0x8de9ad…73be9d](https://explorer-test.qday.info/tx/0x8de9ad71d41ca9864f80dcebff19e4af89e2c1d7fae8d4d5048922f3c473be9d) |
| Seed: 0x0b784b…5f6359.mint from 0x2be911…8fcabe | [0x585d39…f5b6c9](https://explorer-test.qday.info/tx/0x585d39886ea85f558df497a58985d4c8f861daf934d31743d14bfd8d21f5b6c9) |
| Seed: 0x0b784b…5f6359.mint from 0x2be911…8fcabe | [0xdca198…98af5d](https://explorer-test.qday.info/tx/0xdca1985f6fd82cf518474777f16df9de9234e0f3156f419819871099e498af5d) |
| Seed: 0x0b784b…5f6359.mint from 0x2be911…8fcabe | [0xb96ef3…c53a9c](https://explorer-test.qday.info/tx/0xb96ef36b67924910f2e4c35e0e2b4c7cf5ff0c5cf8a4862cac9b0ab710c53a9c) |
| Seed: 0x0b784b…5f6359.mint from 0x2be911…8fcabe | [0xfab105…6e1932](https://explorer-test.qday.info/tx/0xfab105004110f89dd8777a90c4f2775511e3c63732acfa301ab106fc776e1932) |
| Seed: 0xd9b231…222c13.createVault from 0xca28f6…4d7751 | [0xec25bc…dc2f49](https://explorer-test.qday.info/tx/0xec25bc4141f01e48fc26cddaad3974d2f1ce38e6e31d2b385aaeb65d78dc2f49) |
| Seed: 0xbb5bfd…8dc499.setVault from 0x2be911…8fcabe | [0x06fced…e26bb2](https://explorer-test.qday.info/tx/0x06fced143618e4c6d7f0707700111b750e4c2939c96e46ed3cabd8f461e26bb2) |
| Seed: 0x0b784b…5f6359.approve from 0x2be911…8fcabe | [0x43ff9b…7dafb2](https://explorer-test.qday.info/tx/0x43ff9b029d5d94c6f4e48074c719f859f9b06419191ce895d044d1ca027dafb2) |
| Seed: HoldfastVault.deposit from 0x2be911…8fcabe | [0x86f776…8affa3](https://explorer-test.qday.info/tx/0x86f776590dd1347ab033fbe1603140d5ed31979c3db161e1c20fd9cc238affa3) |
| Seed: 0x0b784b…5f6359.approve from 0x56e9cc…cdc55d | [0x2bbf7f…cd9713](https://explorer-test.qday.info/tx/0x2bbf7fbba7a7a6b614e471da46f3de62bb32bf73e14e95aa575c73b88acd9713) |
| Seed: 0xbb5bfd…8dc499.register from 0x56e9cc…cdc55d | [0x3b86c0…f8e999](https://explorer-test.qday.info/tx/0x3b86c0fdfc769a04089e5f202ba507a3d0e177fbcec680dc31df3a4b67f8e999) |
| Seed: 0xf45e7f…9636be.register from 0x56e9cc…cdc55d | [0xcfb6fe…f84f74](https://explorer-test.qday.info/tx/0xcfb6fe7d157f9b1fe5eb4ed9b9c6946537fdca438d4ae60f06624994dbf84f74) |
| Seed: 0xbb5bfd…8dc499.linkAgent from 0x56e9cc…cdc55d | [0xcdd3fe…a21ea3](https://explorer-test.qday.info/tx/0xcdd3feac41e0da96f57b78a97849fb15504224741fbedb7d0f8497c295a21ea3) |
| Seed: 0x0b784b…5f6359.approve from 0x96f6f4…4d6343 | [0xb2742f…e1fbcd](https://explorer-test.qday.info/tx/0xb2742ff908eb335a1fdd7fc9bd8f4e7dfd5342e8d13ad2da8c01f375cbe1fbcd) |
| Seed: 0xbb5bfd…8dc499.register from 0x96f6f4…4d6343 | [0x684c81…665890](https://explorer-test.qday.info/tx/0x684c8119810d321c198cac4a8486644e735f53222fc4f664defc7b96bc665890) |
| Seed: 0xf45e7f…9636be.register from 0x96f6f4…4d6343 | [0xfbf15f…6a22ed](https://explorer-test.qday.info/tx/0xfbf15faa08955dec51c4546d1632adbe3547ac3e9839735a7bf99001326a22ed) |
| Seed: 0xbb5bfd…8dc499.linkAgent from 0x96f6f4…4d6343 | [0x057b2e…2348d6](https://explorer-test.qday.info/tx/0x057b2e500c211d39e848fa099413589743ca3fb667be14098eaa80a67e2348d6) |
| Seed: 0x0b784b…5f6359.approve from 0xff267b…7694e3 | [0x1f3e6c…feae07](https://explorer-test.qday.info/tx/0x1f3e6c049fa65c682c9b2615697cb99c89b987545b2934b5ccd1161560feae07) |
| Seed: 0xbb5bfd…8dc499.register from 0xff267b…7694e3 | [0x68114f…0d6f77](https://explorer-test.qday.info/tx/0x68114f67b926bc6bbfdcb94329c9a86750c74c1038adf7e940c2b7f42c0d6f77) |
| Seed: 0xf45e7f…9636be.register from 0xff267b…7694e3 | [0x14cda2…dc3466](https://explorer-test.qday.info/tx/0x14cda226cfc9619573e132a8f9d469e78251456a640edab1940a1954d5dc3466) |
| Seed: 0xbb5bfd…8dc499.linkAgent from 0xff267b…7694e3 | [0x067acb…f5c4c3](https://explorer-test.qday.info/tx/0x067acb92443ef8dcd50bcf588d2428e15ed1cead9d2d3467fcdbffac2bf5c4c3) |
| grantSession(agent 0x41D4ECC91284a535C8d028c8340CB412b8A4218E, budget 1.0, 24h, instant payees: Kestrel Pharmacy, Kestrel Haulage) | [0x938933…830be0](https://explorer-test.qday.info/tx/0x9389331a98c2f3e301f8e70c5e6c2bdb846951852362bf60f8d72d7ac2830be0) |
| ERC-8004 register (agent, agentId 1876) | [0xe1b907…9a3553](https://explorer-test.qday.info/tx/0xe1b907f11f4cfea2fc73303fc100a9002f470614ea07cbd5b14ebd81829a3553) |

The agent session starts 2026-12-10 12:02 UTC, recallWindow (300s) after the grant; agent/index.mjs waits until then.

Demo-beat transactions come from the app's proof strip and `agent/out/log.jsonl`; copy them into the README's proof table.

Demo vault reset 2026-12-10 15:00 UTC: the app now uses 0x923258414917a6bb2bE3533d3fa077d8ed9c3c76 (was 0xF8597B6B1Fdf197678E8104f18079EAB12eB55ED, whose transactions above stay valid).

## Other vault used for proof

| Vault | What |
|---|---|
| [0xd75Be33C9B77dDd0Fd64A1312306b64A7c8CF20E](https://explorer-test.qday.info/address/0xd75Be33C9B77dDd0Fd64A1312306b64A7c8CF20E) | Test vault from the same factory (`isVault` true, owner 0x6770…3CD1), used for the 20-payment guardian cancel-all in the README: [0x0cc5…21ea](https://explorer-test.qday.info/tx/0x0cc500c213b02f18b53dd4aa710e7c02e5f4c1c3c7348a548e9d37c873de21ea), 600,550 gas |

Demo vault reset 2026-12-10 19:43 UTC: the app now uses 0x94a12f588a4c3918a5c9BA39C00c59e029920c0A (was 0x923258414917a6bb2bE3533d3fa077d8ed9c3c76, whose transactions above stay valid).
Its recovery address 0x48487657B5C50C287cE66c0001739F31b55206c3 has never sent a transaction (eth_getTransactionCount = 0 at block 5361865), so its public key is not on chain and rescue() on this vault is Q-Day safe.

| Step | Tx |
|---|---|
| Seed: MockTUSD8.mint | [0xd523fd…c03fa4](https://explorer-test.qday.info/tx/0xd523fdb894a1e49fbec332636bd9b5612e890e9ead172c5d08903fca98c03fa4) |
| Seed: HoldfastFactory.createVault | [0x65ca69…4d75c7](https://explorer-test.qday.info/tx/0x65ca699d1e430dd255fd7d2a478ba5ca11255e95d7dc000105e4d1dbe24d75c7) |
| Seed: PayeeBondRegistry.setVault | [0x094f3a…c85cd0](https://explorer-test.qday.info/tx/0x094f3acdc956c47f3012d7ac64bcc2f6330a12a509f5e6cea17568ab55c85cd0) |
| Seed: MockTUSD8.approve | [0xaff489…0ce9a5](https://explorer-test.qday.info/tx/0xaff489955bc210d4c7724d35bd66a322c742a3154b355245e86ee2751a0ce9a5) |
| Seed: HoldfastVault.deposit | [0xe2ee42…cb94ae](https://explorer-test.qday.info/tx/0xe2ee4285dc0ab872c1d27d7bf29de4b62bbca85e58f549760a83ab0740cb94ae) |
| grantSession(agent 0x41D4ECC91284a535C8d028c8340CB412b8A4218E, budget 1.0, 24h, instant payees: Kestrel Pharmacy, Kestrel Haulage) | [0xa3dde1…f54f35](https://explorer-test.qday.info/tx/0xa3dde1da6a27c530fbefb9cd85f6f6ef4d96ee6e3fda2af9f36546b64ff54f35) |
