# AGENTS.md — FiyatMühür (PriceSeal)

> Context file for AI coding agents (Claude Code, Cursor, Codex, etc.). Read this whole file before writing code.
> Can be copied as `CLAUDE.md` or `.cursorrules`. Human team: Mustafa (on-chain) and Emre (off-chain).

## 0. Mission and constraints (read first)

You are helping a 2-person team build a hackathon prototype in **one day** (Monad Blitz Kayseri v2, 19 Dec 2026, in person). Development time is about **5 hours**; demos are in the evening. Judging: projects must pass 3 basic filters (believed to include a public GitHub repo and a Monad testnet deployment), then **80% jury (Monad Foundation and partners) + 20% audience vote**.

Your priorities, in order:

1. **A working end-to-end demo beats completeness.** Never start a feature that cannot be finished and demoed.
2. **Stay inside the file ownership rules** (section 7). Never edit a folder owned by the other developer.
3. **Never invent facts:** contract addresses, token addresses, RPC URLs, package names, API shapes. If a value is marked `VERIFY` below, confirm it from official docs or ask the human before using it.
4. Keep code simple, readable and testable. No premature abstraction.

## 1. Product in one paragraph

FiyatMühür is a network where **AI agents buy verified Turkish e-commerce prices from other AI agents**. Each query is paid per request with **x402** micropayments on **Monad**. Seller agents return prices **signed with EIP-712** ("sealed"). The buyer asks the **same question to at least 3 independent seller agents** and submits all signed answers to an on-chain contract. The contract **verifies every signature, computes the median on-chain, and slashes the stake** of any seller whose price deviates beyond a threshold; the slashed amount is paid to the buyer as compensation.

**Tagline for the pitch:** "Not reputation, collateral: the lying agent loses money, the deceived agent gets compensated."

## 2. Why this exists (problem framing for pitch and design decisions)

- AI shopping assistants increasingly research prices on behalf of users, but:
  1. Sites block bots. Since 15 Sep 2026 Cloudflare blocks AI agent crawlers by default on new sites' ad-supported pages and is moving to "pay per use".
  2. Scraped prices are often wrong (stale cache, wrong product match, deliberate misinformation).
  3. Micropayments are impossible with cards: a single price query is worth fractions of a cent, far below card fixed fees (one 2026 report: 76% of agent transactions fall below the $0.30 card fee floor).
- Existing competitors (e.g. Syntalic Pricing Intelligence, compute price feeds like Corpus, the Monad Metropolis 2026 grand champion) sell data from **a single trusted provider**. FiyatMühür's differentiator: **multiple independent sources + on-chain cross-check + economic penalty**. Reputation-only systems (e.g. ERC-8004 reputation) are Sybil-prone because identities are free; **stake makes every identity cost capital**.
- Long-term vision (mention in pitch, do not build today): a verified price-history infrastructure for Türkiye, used by price-protection products (the team's other project, CashDiff, refunds users when prices drop), sellers proving discount-law compliance (Turkish law requires discounts to be computed from the lowest price in the previous 30 days, and the burden of proof is on the advertiser), and consumer-rights cases. The same architecture is data-agnostic (FX/gold rates, fuel prices, tickets).

## 3. Monad: what you must know

### 3.1 Basics

- Monad is an **EVM-compatible Layer 1** (bytecode-level). Solidity, Foundry, viem, wagmi and MetaMask work unchanged.
- Mainnet launched 24 Nov 2025. Core client is developed by **Category Labs**; ecosystem run by **Monad Foundation**.
- Performance architecture: optimistic **parallel execution** (results equivalent to serial order), **asynchronous execution** (execution decoupled from consensus), **MonadBFT** consensus (HotStuff family), **MonadDb** (custom state DB on SSD), JIT compilation.
- **Block time: 300 ms** (since MIP-12, July 2026). Finality about **600 ms** (speculative finality after 1 block).
- Max contract size: **128 KB** (Ethereum: 24 KB).

### 3.2 Network values

| Item | Value |
|---|---|
| Testnet chain ID | `10143` (CAIP-2: `eip155:10143`) |
| Mainnet chain ID | `143` (CAIP-2: `eip155:143`) |
| Testnet RPC | `https://testnet-rpc.monad.xyz` — VERIFY at docs.monad.xyz |
| Faucet | `https://faucet.monad.xyz` — VERIFY |
| Explorer (testnet) | VERIFY at docs.monad.xyz (network information page) |
| Native token | MON |

**We deploy to testnet only.**

### 3.3 Behavior that differs from Ethereum (these will bite you)

1. **Fees are charged on the gas LIMIT, not gas used.** Never hardcode huge gas limits. Use `estimateGas` plus a small buffer (~7.5%, the Category Labs suggestion). This matters a lot for the buyer swarm.
2. **Reserve balance rule:** accounts must keep a minimum MON balance; transactions that would push below it can fail. Fund test wallets generously from the faucet.
3. `eth_sendRawTransaction` may accept a transaction that later fails (nonce gap, insufficient balance). Always wait for the receipt and show "sent" and "confirmed" as separate states in the UI.
4. EIP-4844 blob transactions are not supported.
5. **Parallel execution and hot storage slots:** transactions writing the same storage slot are effectively serialized. **Never use a single global counter or a single shared balance** updated by every query. Use per-seller and per-buyer mappings.
6. **MIP-8 (MONAD_TEN, Sept 2026): page-based storage pricing.** Storage reads are priced in pages of **128 consecutive slots**; data kept together is up to ~98% cheaper to read. Keep each agent's fields in **one struct** so they sit in contiguous slots. Side effect: Monad's state trie no longer matches Ethereum's format, so Ethereum-style state proofs do not work directly (irrelevant for us; do not design around Ethereum storage proofs).

### 3.4 Monad's 2026 agenda (use for design and pitch alignment)

Live:
- **x402 agentic payments:** Monad runs its own **x402 facilitator** (verifies and settles payments, pays gas on behalf of the client). The Coinbase CDP x402 facilitator also supports Monad **mainnet only**. There is an MPP (Machine Payments Protocol) SDK: `@monad-crypto/mpp`.
- **Monad Foundation joined the x402 Foundation** (29 Jun 2026) alongside Coinbase, Circle and Cloudflare.
- **ERC-8004** (trustless agents: Identity, Reputation, Validation registries) is supported in the ecosystem.
- **MIP-12** (300 ms blocks), **MIP-8** (page storage), **MONAD_NINE** (linear memory, reserve-balance precompile, Fusaka EIPs).
- Monad support is being upstreamed into Foundry.

Research / not on mainnet:
- **Cadence:** multiple-concurrent-proposer consensus (target 100 ms blocks, ~200 ms finality, MEV resistance). Quantum Cadence: post-quantum variant.
- **BTX:** batch threshold encryption for an encrypted mempool (a previous Kayseri Blitz 3rd place, "Betex", implemented it).
- **Monad Private Settlement:** on testnet for institutions since Dec 2026.

Ecosystem risks (design answers are in section 6.6): MON token at all-time lows around the 24 Nov 2026 unlock; Echo Protocol exploit in May 2026 (~$816K, caused by a **compromised admin key**, application layer, not Monad itself); spoofed ERC-20 transfer attacks at launch; "dead chain" criticism. **Consequence for us:** pay in USDC (not MON), keep contracts admin-free, verify payments through the facilitator, keep the code chain-agnostic EVM.

## 4. x402: what you must know

x402 revives HTTP status code **402 Payment Required** for per-request payments in stablecoins, without accounts or API keys.

**Flow:**

1. Client requests a resource: `GET /price?productKey=0x...`
2. Server responds **402** with payment requirements: scheme (`exact`), network (`eip155:10143`), asset (USDC contract address), amount (atomic units), `payTo` (seller address), and timeout.
3. Client signs a payment authorization. For USDC this is an **EIP-3009 `transferWithAuthorization`** signature: gasless for the client.
4. Client retries the request with the payment payload in a header. The header name differs between x402 versions (v1: `X-PAYMENT`). **VERIFY** against the version of the library you install.
5. Server (via middleware) calls the facilitator: `POST /verify`, then `POST /settle`. The facilitator submits the transfer on-chain and pays gas.
6. **Only after settlement succeeds** does the server return **200** with the data (and a payment-response header).

**Monad x402 facilitator:** `https://x402-facilitator.molandak.org`, endpoints `GET /supported`, `POST /verify`, `POST /settle`. Testnet and mainnet. Call `GET /supported` first to learn the **supported networks, schemes and asset addresses**. Do not guess the testnet USDC address; read it from `/supported` or docs.monad.xyz/guides/x402.

**Libraries:** use the official x402 TypeScript packages (server middleware for Express, client wrapper for fetch/axios). Package names changed between versions; **VERIFY the current names and API** in docs.monad.xyz/guides/x402 and the x402 repository before installing. Configure the middleware with the Monad facilitator URL, not the default Coinbase one (Coinbase's does not support Monad testnet).

**Security rule:** a seller agent must **never** treat a seen `Transfer` event as proof of payment (spoofed transfers exist). Proof of payment is the facilitator's successful settle response for the exact amount, asset and `payTo`.

## 5. Tech stack (use these, do not substitute without asking)

| Layer | Technology |
|---|---|
| Monorepo | pnpm workspaces (or npm workspaces if pnpm is missing), Node.js 20+ |
| Contracts | Solidity `^0.8.24`, **Foundry** (forge, cast, anvil), OpenZeppelin Contracts v5 (`ECDSA`, `EIP712`, `SafeERC20`, `IERC20`) |
| Agents | TypeScript, Express, **viem** (signing, contract calls, `signTypedData`), x402 server and client packages, `dotenv` |
| Dashboard | Next.js (App Router) + TypeScript, viem (`watchContractEvent` / `getLogs`), simple CSS or Tailwind |
| Data | `agents/seller/data/prices.json` mock dataset (Turkish e-commerce products). Live scraping is optional and must never block the demo |
| Tests | `forge test` for contracts; minimal script-level tests for agents |

## 6. Specification

### 6.1 Repository layout

```
/
├── AGENTS.md
├── package.json            # workspace root (written once in PR-0)
├── .env.example
├── shared/                 # OWNER: Mustafa
│   ├── types.ts            # Attestation type, mirrors Solidity
│   ├── constants.ts        # thresholds, ports, chain id
│   ├── eip712.ts           # domain + types for signTypedData
│   ├── abi/PriceMarket.json
│   └── deployments.json    # { "priceMarket": "0x...", "stakeToken": "0x...", "chainId": 10143 }
├── contracts/              # OWNER: Mustafa (Foundry project)
│   ├── src/PriceMarket.sol
│   ├── src/MockUSDC.sol    # only if the facilitator's USDC cannot be used for staking
│   ├── test/PriceMarket.t.sol
│   └── script/Deploy.s.sol
├── agents/
│   ├── seller/             # OWNER: Emre
│   └── buyer/              # OWNER: Emre
├── dashboard/              # OWNER: Emre
└── docs/                   # OWNER: Emre
```

### 6.2 Attestation (identical in Solidity and TypeScript)

```solidity
struct Attestation {
    bytes32 productKey; // keccak256(abi.encodePacked("site:productCode:variant"))
    uint256 price;      // in kuruş (1 TL = 100 kuruş)
    uint64  timestamp;  // unix seconds
    address seller;     // signer
    address buyer;      // the requesting buyer; prevents others from reusing the attestation
    uint256 nonce;      // unique per seller; replay protection
}
```

EIP-712 domain: `name: "FiyatMuhur"`, `version: "1"`, `chainId: 10143`, `verifyingContract: <PriceMarket address>`.

`shared/eip712.ts` exports the domain builder and the `types` object for viem's `signTypedData`, so the signing (seller) and verification (contract) sides cannot drift.

### 6.3 Contract: `PriceMarket.sol`

State (per-address, struct-packed for MIP-8 and parallel execution):

```solidity
struct SellerInfo {
    uint256 stake;
    uint64  lastSlashedAt;
    uint32  verifiedCount;
    uint32  slashedCount;
}
mapping(address => SellerInfo) public sellers;
mapping(address => mapping(uint256 => bool)) public usedNonce; // seller => nonce => used
IERC20 public immutable stakeToken;
```

Functions:

| Function | Behavior |
|---|---|
| `stake(uint256 amount)` | `safeTransferFrom` the stake token from the seller; add it to `sellers[msg.sender].stake`; emit `Staked` |
| `withdraw(uint256 amount)` | Return unlocked stake. Keep it simple: allowed if `block.timestamp > lastSlashedAt + 1 hours` |
| `submitBatch(Attestation[] calldata atts, bytes[] calldata sigs)` | See below |
| `stakeOf(address)` | View helper for the dashboard |

`submitBatch` rules, in order (revert with custom errors):

1. `atts.length >= MIN_SOURCES` (3) and `<= MAX_SOURCES` (5); `atts.length == sigs.length`.
2. All attestations have the same `productKey`, `buyer == msg.sender`, and timestamps within `WINDOW` (300 s) of each other and not in the future.
3. Sellers are distinct; each has `stake >= MIN_STAKE`.
4. Each signature recovers to `att.seller` (OpenZeppelin `EIP712._hashTypedDataV4` + `ECDSA.recover`); each `(seller, nonce)` is unused, then marked used.
5. Compute the **median** on-chain: copy prices to memory, insertion sort (n ≤ 5), take the middle (for even n, the lower-middle).
6. For each seller: `deviationBps = |price - median| * 10000 / median`. If `deviationBps > THRESHOLD_BPS` (200): slash `SLASH_BPS` (1000 = 10%) of their stake, transfer it to `msg.sender`, emit `Slashed`. Otherwise increment `verifiedCount`.
7. Emit `BatchVerified(productKey, median, count)`.

Events:

```solidity
event Staked(address indexed seller, uint256 amount);
event BatchVerified(bytes32 indexed productKey, uint256 median, uint256 count);
event Slashed(address indexed seller, address indexed buyer, uint256 amount, uint256 deviationBps);
```

Hard rules:
- **No owner, no admin, no upgradeability, no pause.** Constants are immutable. (Answer to the Echo Protocol admin-key exploit.)
- Checks-effects-interactions; update state before any token transfer. Use `SafeERC20`.
- No global counters written on every query (parallel execution).
- Required Foundry tests: honest batch (no slash); one liar slashed and the buyer receives exactly the slashed amount; bad signature reverts; replayed nonce reverts; wrong buyer reverts; mixed productKey reverts; unstaked seller reverts; stale timestamp reverts.

### 6.4 Seller agent (`agents/seller`)

- Express server; one process per port: `4001`, `4002`, `4003`.
- `GET /price?productKey=0x...` protected by x402 middleware (price per query, e.g. `$0.001` USDC; `payTo` = this seller's address; facilitator = Monad facilitator URL).
- After payment settles: look up the price in `data/prices.json`, build an `Attestation` (`buyer` taken from the paying address or a `buyer` query param that must equal the payer), sign it with `signTypedData`, and return `{ attestation, signature }`.
- `LIE=true` env flag: return a price inflated by 15–25% (configurable). Exactly one of the three demo sellers runs with it.
- Each seller has its own private key in `.env` (`SELLER_PK_1..3`). Never log keys.

### 6.5 Buyer agent (`agents/buyer`)

- Uses the x402 client to query all three sellers in parallel (`Promise.all`); collects `{ attestation, signature }`.
- Verifies each signature off-chain first (viem `verifyTypedData`) and shows the off-chain median (fast feedback for the demo).
- Calls `submitBatch` with gas from `estimateGas` plus a ~7.5% buffer (never a fixed large gas limit; Monad charges the gas limit).
- `swarm.ts`: loops over N products and M rounds, logging the number of queries, total cost in USDC, average time to finality, and slashes. Use these numbers in the pitch.

### 6.6 Dashboard (`dashboard`)

- Reads `shared/deployments.json` and `shared/abi/PriceMarket.json`.
- Live panels: query feed (`BatchVerified`), seller stake bars (`stakeOf` + `Slashed`), compensation counter, average settle and finality time.
- An "If this ran on Ethereum" panel: same query count × ~12 s blocks and an illustrative per-tx gas cost. Label it clearly as an estimate.
- The demo moment: the liar's stake bar visibly shrinks and the buyer's compensation counter rises.

### 6.7 Configuration (`shared/constants.ts`, `.env.example`)

```
MIN_SOURCES=3  MAX_SOURCES=5  WINDOW=300  THRESHOLD_BPS=200  SLASH_BPS=1000
MIN_STAKE=10 USDC (atomic units per token decimals)
SELLER_PORTS=4001,4002,4003
RPC_URL=<VERIFY>   CHAIN_ID=10143
FACILITATOR_URL=https://x402-facilitator.molandak.org
DEPLOYER_PK=  BUYER_PK=  SELLER_PK_1=  SELLER_PK_2=  SELLER_PK_3=
```

The contract constants are compile-time; the TS constants must match them.

## 7. Team workflow and file ownership

| Folder | Owner |
|---|---|
| `contracts/`, `shared/`, root files | Mustafa |
| `agents/seller/`, `agents/buyer/`, `dashboard/`, `docs/`, `README.md` | Emre |

**If you (the AI agent) are working for one developer, only create or modify files in that developer's folders.** If a change is needed in `shared/`, write the proposed diff in your answer and tell the human to ask Mustafa; do not apply it.

PRs and merge order (one branch per PR, squash merge, rebase on `origin/main` before opening):

1. PR-0 `chore/scaffold` (Mustafa): scaffold + `shared/` interfaces (sections 6.1, 6.2, 6.7)
2. PR-1 `feat/contract-core` (Mustafa): stake, withdraw, EIP-712 verify, tests
3. PR-2 `feat/seller-agent` (Emre): x402 server, mock data, signing, `LIE` mode
4. PR-3 `feat/deploy-v1` (Mustafa): testnet deploy, ABI + `deployments.json`. **Checkpoint 1:** signed price returned + contract deployed
5. PR-4 `feat/slashing` (Mustafa): `submitBatch`, median, slash, events, redeploy
6. PR-5 `feat/buyer-agent` (Emre): cross-check, `submitBatch`, swarm. **Checkpoint 2:** end-to-end flow; the liar gets slashed
7. PR-6 `feat/dashboard` (Emre): live UI. **Checkpoint 3: feature freeze (T+4:15)**
8. PR-7 `feat/erc8004` (Mustafa, optional): forward results to an ERC-8004 reputation registry
9. PR-8 `docs/demo` (Emre): README, demo script, backup video notes

Commit style: `feat(contracts): ...`, `feat(seller): ...`, `fix(dashboard): ...`. Never commit `.env`.

## 8. Cut plan (if behind schedule)

- If checkpoint 1 slips past T+2:00: replace x402 with a mocked payment step; keep signatures and slashing.
- If checkpoint 2 slips past T+4:00: drop PR-7 entirely; replace the dashboard with explorer links and terminal output.
- **Never cut:** signed prices, on-chain slashing, the live "liar loses stake" moment.

## 9. Known limitations (be honest about these; never claim otherwise)

- A colluding majority of sellers can move the median. Mitigation: more independent staked sellers; zkTLS source proofs are on the roadmap.
- Legitimately different prices (campaigns, personalized prices, variants) need precise `productKey`s and the tolerance band.
- Scraping real sites may conflict with their terms of service; the demo uses mock data.
- Do not write "mathematically impossible" or similar absolute claims anywhere. Say "lying is made expensive".

## 10. Glossary

- **Attestation / seal (mühür):** a price signed by a seller agent with EIP-712.
- **Stake / collateral (teminat):** USDC locked by a seller in `PriceMarket`.
- **Slash (ceza):** removing part of a lying seller's stake.
- **Compensation (tazminat):** the slashed amount paid to the buyer.
- **Facilitator:** the x402 service that verifies and settles payments on-chain.
- **kuruş:** 1/100 of a Turkish lira; all prices are integers in kuruş.
