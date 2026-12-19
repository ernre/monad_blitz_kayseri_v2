# FiyatMühür: build plan (PRs and commits)

This replaces the two-person split in the original task plan. There are no owners: **whoever is available picks the next open PR whose dependencies are merged**, opens it, and finishes it. The spec lives in `AGENTS.md`; this file only says in which order to build it.

## How to work

1. **Claim before you start.** Open a draft PR (or comment "taking PR-N" in the team chat) as soon as you start, so nobody builds the same thing twice.
2. **One PR = one branch = one area.** Use the branch names below. Do not touch files that another open PR is changing.
3. **Small commits, in the order listed.** Each commit below should build and, where tests exist, pass them. Commit style: `type(scope): message`, e.g. `feat(contracts): add submitBatch median`.
4. **Before opening or merging:** `git fetch && git rebase origin/main`.
5. **Merge:** squash merge into `main`. No direct pushes to `main`.
6. **Review:** if a second person is around, they review within 5 minutes. If not, the author merges once `forge test` (and any agent smoke test) passes. Waiting is more expensive than writing.
7. **Secrets:** only in `.env`, never committed. Keep `.env.example` current.
8. **Interface changes** (Attestation, EIP-712 domain, function signatures, events) need a small separate PR, because every other part depends on them.

## Decisions already made

- **Attestation includes `buyer`** (as in `AGENTS.md` 6.2). The original PDF plan left it out; without it anyone could resubmit another buyer's signed answers and collect the compensation.
- **Stake token:** our own `MockUSDC` (6 decimals) by default, so staking does not depend on faucet limits. x402 payments still use the facilitator's real testnet USDC.
- **One contract deploy**, after slashing is done (no "v1 then redeploy" step), because nobody is waiting on an early ABI.
- **Toolchain:** Node 24, pnpm workspaces, Foundry 1.11, OpenZeppelin Contracts v5.

## Dependency graph

```
PR-0 scaffold ──► PR-1 contract core ──► PR-2 slashing ──► PR-3 deploy ──► PR-5 buyer ──► PR-6 dashboard ──► PR-7 voice ──► PR-8 docs
      │                                                        │
      └──────────────► PR-4 seller agent ──────────────────────┘ (PR-5 needs PR-3 and PR-4)
                                                   PR-2 ──► PR-9 ERC-8004 (stretch)
```

With one developer, build them in number order. With two, the second person can take **PR-4** as soon as PR-0 is merged, **PR-6** as soon as PR-3 is merged, and **PR-7** commit 2 (agent setup script) at any time.

## PRs and commits

Times are estimates for one developer with an AI agent. T+0 is the start of development.

### PR-0 `chore/scaffold` (15 min, no dependencies)

1. `chore: add pnpm workspace, .gitignore, .nvmrc, .env.example`
2. `feat(shared): add Attestation type, constants and EIP-712 domain` (`shared/types.ts`, `shared/constants.ts`, `shared/eip712.ts`)
3. `chore: add wallet generation script` (creates the five test keys in `.env` if missing and prints their addresses: deployer, buyer, seller 1–3)

Done when: `pnpm install` works and the script prints five addresses. **Then human step H1 can start.**

### PR-1 `feat/contract-core` (35 min, after PR-0)

1. `chore(contracts): init Foundry project with OpenZeppelin v5`
2. `feat(contracts): add MockUSDC with public mint`
3. `feat(contracts): add PriceMarket stake, withdraw, stakeOf`
4. `feat(contracts): add EIP-712 attestation verification`
5. `test(contracts): cover stake, withdraw lock and signature recovery`

Done when: `forge test` passes.

### PR-2 `feat/slashing` (45 min, after PR-1)

1. `feat(contracts): validate batches in submitBatch` (source count, same productKey, buyer == msg.sender, time window, distinct staked sellers, signatures, nonces)
2. `feat(contracts): compute on-chain median and slash deviating sellers` (insertion sort, threshold, 10% slash paid to buyer, events)
3. `feat(contracts): add withdrawal unbonding so stake stays slashable` (added: without it a liar could withdraw before the buyer submits)
4. `test(contracts): add the required submitBatch tests` (all eight cases in `AGENTS.md` 6.3)

Done when: `forge test` passes, including "one liar slashed and buyer receives exactly the slashed amount".

### PR-3 `feat/deploy` (20 min, after PR-2 and H1)

1. `feat(contracts): add deploy script for MockUSDC and PriceMarket`
2. `chore(shared): export ABI and deployments.json`
3. `feat(contracts): add script that mints MockUSDC to sellers and stakes them`

Done when: the contract is on Monad testnet, the explorer shows it, and three sellers have stake. **Checkpoint 1 (T+1:55).**

### PR-4 `feat/seller-agent` (50 min, after PR-0)

1. `feat(seller): add mock Turkish e-commerce price dataset` (the productKey helper already exists in `shared/productKey.ts`)
2. `feat(seller): serve signed attestations from GET /price` (no payment yet)
3. `feat(seller): add LIE mode and a start script for ports 4001-4003`
4. `feat(seller): require x402 payment through the Monad facilitator` (needs H2)

Commit 4 is the riskiest one (package names and the facilitator must be verified). It is last and isolated so it can be reverted. **Time box: 30 minutes, or past T+2:45 → use a mocked payment step instead and move on.**

### PR-5 `feat/buyer-agent` (40 min, after PR-3 and PR-4)

1. `feat(buyer): query three sellers in parallel and verify signatures off-chain` (with x402 client, or the mock if PR-4 commit 4 was cut)
2. `feat(buyer): submit batches with estimateGas plus 7.5% buffer`
3. `feat(buyer): add swarm runner with query, cost, finality and slash metrics`

Done when: one command runs a round and the liar's stake drops on-chain. **Checkpoint 2 (T+3:25).**

### PR-6 `feat/dashboard` (40 min, after PR-3)

1. `feat(dashboard): scaffold Next.js app reading ABI and deployments`
2. `feat(dashboard): show live batch feed, stake bars and compensation counter`
3. `feat(dashboard): add the "if this ran on Ethereum" estimate panel`

Done when: running the swarm visibly shrinks the liar's stake bar. **Checkpoint 3: core complete (T+4:05).**

### PR-7 `feat/voice` (35 min, after PR-5 and PR-6, needs H5)

A Turkish voice assistant built on the ElevenLabs Agents Platform. A user asks out loud, for example "Trendyol'da iPhone 16 128 GB kaç para?". The buyer agent then pays three sellers over x402 and the contract cross-checks the answers. The assistant reads back the verified price and says whether a lying seller was slashed. Spec: `AGENTS.md` 6.7.

1. `feat(buyer): expose a local HTTP API for one verified round` (`GET /products`, `POST /round` with a free-text product query; listens on localhost only)
2. `feat(voice): add script that creates the ElevenLabs agent and its client tool` (`pnpm voice:setup`; writes `ELEVENLABS_AGENT_ID` to `.env`)
3. `feat(dashboard): add voice panel with a signed-URL route and the price client tool`

Done when: a spoken question produces a spoken verified price, and the round shows up in the live feed. **Time box: 35 minutes. If it is not working by T+4:40, drop it**; the core demo does not depend on it. **Feature freeze: T+4:40.**

### PR-8 `docs/demo` (20 min, after PR-5 and PR-6)

1. `docs: add README with setup and run steps`
2. `docs: add demo script and pitch notes`

### PR-9 `feat/erc8004` (stretch, 45 min, after PR-2)

1. `feat(contracts): forward verify and slash results to an ERC-8004 reputation registry`

Only if everything above is merged with time to spare. Never merged after feature freeze.

## Human-only steps

These need a person (faucets have CAPTCHAs or logins, and some choices are yours):

| Step | When | What |
|---|---|---|
| H1 | Right after PR-0 | Get testnet MON from the Monad faucet for the five addresses the wallet script prints |
| H2 | Before PR-4 commit 4 | Get testnet USDC for the buyer address from https://faucet.circle.com (USDC, Monad Testnet; 1 USDC per 2 hours, enough for ~330 rounds of 3 queries) |
| H3 | Each PR | Review or merge (see rule 6) |
| H4 | Before judging | Make the GitHub repo public, record the backup demo video, run the demo |
| H5 | Before PR-7 | Create an ElevenLabs API key (if you restrict its scopes, allow the Agents / Conversational AI endpoints) and paste it into `.env` as `ELEVENLABS_API_KEY` yourself. Never paste it into a chat or commit it |
| H6 | Demo | Allow the browser microphone for the dashboard; use a headset or a quiet spot so the venue noise does not trigger the agent |

## Checkpoints and cuts

| Checkpoint | Target | If missed |
|---|---|---|
| 1: contract deployed, sellers staked | T+1:55 | Stop polishing tests beyond the required eight; deploy what passes |
| x402 working | T+2:45 | Replace x402 with a mocked payment step; keep signatures and slashing |
| 2: end to end, liar slashed | T+3:25 | Past T+3:45: drop PR-7 and PR-9; dashboard becomes explorer links plus terminal output |
| 3: core complete (dashboard live) | T+4:05 | Past T+4:15: drop PR-7 (voice) and go straight to docs and demo practice |
| Feature freeze | T+4:40 | Nothing new after this; only fixes, docs and demo practice |

**Never cut:** signed prices, on-chain slashing, the live "liar loses stake" moment.
