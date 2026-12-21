# AGENTS.md — FiyatMühür (PriceSeal)

> Context file for AI coding agents (Claude Code, Cursor, Codex, etc.). Read this whole file before writing code.
> Can be copied as `CLAUDE.md` or `.cursorrules`. There are no fixed owners: whoever is available picks the next PR in `docs/PLAN.md`.

## 0. Mission and constraints (read first)

You are helping a small team (possibly a single developer) build a hackathon prototype in **one day** (Monad Blitz Kayseri v2, 19 Dec 2026, in person). Development time is about **5 hours**; demos are in the evening. Judging: projects must pass 3 basic filters (believed to include a public GitHub repo and a Monad testnet deployment), then **80% jury (Monad Foundation and partners) + 20% audience vote**.

Your priorities, in order:

1. **A working end-to-end demo beats completeness.** Never start a feature that cannot be finished and demoed.
2. **Stay inside the scope of the current PR** (section 7, `docs/PLAN.md`). Never edit files another open PR is changing; interface changes get their own small PR.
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
| Testnet RPC | `https://testnet-rpc.monad.xyz` (20 rps; verified live). Alternatives: `https://rpc-testnet.monadinfra.com`, `https://rpc.ankr.com/monad_testnet` |
| Faucet (MON) | `https://faucet.monad.xyz` |
| Explorer (testnet) | `https://testnet.monadvision.com`, `https://testnet.monadscan.com` |
| Testnet USDC (x402) | `0x534b2f3A21130d7a60830c2Df862319e593943A3`, 6 decimals, EIP-712 domain name `"USDC"`, version `"2"`. Faucet: `https://faucet.circle.com` (1 USDC per address every 2 hours) |
| Native token | MON |

Values verified on 2026-12-19 against docs.monad.xyz (testnet page and x402 guide) and the live RPC. They also live in `shared/constants.ts` and `.env.example`.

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
4. Client retries the request with the payment payload in a header. **The Monad facilitator supports x402 v2 only.** v2 headers: `PAYMENT-REQUIRED` (base64, on the 402 response), `PAYMENT-SIGNATURE` (client retry), `PAYMENT-RESPONSE` (on success). v1's `X-PAYMENT` does not apply.
5. Server (via middleware) calls the facilitator: `POST /verify`, then `POST /settle`. The facilitator submits the transfer on-chain and pays gas.
6. **Only after settlement succeeds** does the server return **200** with the data (and a payment-response header).

**Monad x402 facilitator:** `https://x402-facilitator.molandak.org`, endpoints `GET /supported`, `POST /verify`, `POST /settle`. Testnet and mainnet. `GET /supported` lists `exact` (and `upto`, `batch-settlement`) for `eip155:10143`, x402 version 2. It does **not** list asset addresses; the testnet USDC address is in section 3.2.

**Libraries (x402 v2, `@x402/*` scope):** server `@x402/express` + `@x402/core` + `@x402/evm` (`x402ResourceServer`, `HTTPFacilitatorClient` from `@x402/core/server`, `ExactEvmScheme` from `@x402/evm/exact/server`); client `@x402/fetch` (`wrapFetchWithPayment`) + `x402Client` from `@x402/core/client` + `ExactEvmScheme` from `@x402/evm`. Use `@x402/evm >= 2.22.0` (installed: 2.34.0). Since 2.34 `@x402/evm` lists testnet USDC for `eip155:10143`, but `agents/seller/src/paywall.ts` pins the price as an explicit `AssetAmount` anyway (`amount: "1000"`, `asset` = testnet USDC, `extra: { name: "USDC", version: "2" }`), so a library default cannot change what is charged. Express API (checked against the installed package): `paymentMiddleware({ "GET /price": { accepts: {...} } }, new x402ResourceServer(new HTTPFacilitatorClient({ url })).register("eip155:10143", new ExactEvmScheme()))`. The middleware holds back the handler's response, settles, and only then sends it; a handler status >= 400 is sent without settling. The payer is `decodePaymentSignatureHeader(header).payload.authorization.from` (`@x402/core/http`). Configure the Monad facilitator URL, not the default Coinbase one (Coinbase's does not support Monad testnet).

**Security rule:** a seller agent must **never** treat a seen `Transfer` event as proof of payment (spoofed transfers exist). Proof of payment is the facilitator's successful settle response for the exact amount, asset and `payTo`.

## 5. Tech stack (use these, do not substitute without asking)

| Layer | Technology |
|---|---|
| Monorepo | pnpm workspaces, Node.js 24 |
| Contracts | Solidity `^0.8.24`, **Foundry** (forge, cast, anvil), OpenZeppelin Contracts v5 (`ECDSA`, `EIP712`, `SafeERC20`, `IERC20`) |
| Agents | TypeScript, Express, **viem** (signing, contract calls, `signTypedData`), x402 server and client packages, `dotenv` |
| Dashboard | Next.js (App Router) + TypeScript, viem (`watchContractEvent` / `getLogs`), simple CSS or Tailwind |
| Voice | ElevenLabs Agents Platform: `@elevenlabs/react` in the dashboard, REST API (`xi-api-key` header) for setup and signed URLs |
| Data | `agents/seller/data/prices.json` mock dataset (Turkish e-commerce products). Live scraping is optional and must never block the demo |
| Tests | `forge test` for contracts; minimal script-level tests for agents |

## 6. Specification

### 6.1 Repository layout

```
/
├── AGENTS.md
├── package.json            # workspace root (PR-0)
├── .env.example
├── shared/                 # interfaces shared by all parts; changes get their own PR
│   ├── types.ts            # Attestation type, mirrors Solidity
│   ├── constants.ts        # thresholds, ports, chain id
│   ├── eip712.ts           # domain + types for signTypedData
│   ├── abi/PriceMarket.json
│   └── deployments.json    # { "priceMarket": "0x...", "stakeToken": "0x...", "chainId": 10143 }
├── contracts/              # Foundry project
│   ├── src/PriceMarket.sol
│   ├── src/MockUSDC.sol    # stake token (decision in docs/PLAN.md)
│   ├── test/PriceMarket.t.sol
│   └── script/Deploy.s.sol
├── agents/
│   ├── seller/
│   └── buyer/
├── dashboard/
└── docs/                   # PLAN.md, demo script, pitch notes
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
    uint256 stake;             // includes a pending withdrawal (still slashable)
    uint64  lastSlashedAt;
    uint32  verifiedCount;
    uint32  slashedCount;
    uint64  withdrawableAt;    // 0 = no pending withdrawal
    bool    hasAgent;          // ERC-8004 agentId 0 exists, so a flag marks "linked"
    uint256 pendingWithdrawal;
    uint256 agentId;           // ERC-8004 agent, if hasAgent
}
mapping(address => SellerInfo) public sellers;
mapping(address => mapping(uint256 => bool)) public usedNonce; // seller => nonce => used
IERC20 public immutable stakeToken;
IERC8004Identity public immutable identityRegistry;     // both address(0) = ERC-8004 off
IERC8004Reputation public immutable reputationRegistry;
```

Constructor: `PriceMarket(IERC20 token, address identity, address reputation)`; the registries must be both set or both zero. The deploy script passes the Monad testnet registries (Identity `0x8004A818BFB912233c491871b3d84c89A494BD9e`, Reputation `0x8004B663056A597Dffe9eCcC1965A193B7388713`, from github.com/erc-8004/erc-8004-contracts and checked on-chain) when their code exists on the chain, zero otherwise.

Functions:

| Function | Behavior |
|---|---|
| `stake(uint256 amount)` | `safeTransferFrom` the stake token from the seller; add it to `sellers[msg.sender].stake`; emit `Staked` |
| `requestWithdraw(uint256 amount)` | Start unbonding `amount` (≤ stake); it stays in `stake` and slashable for `UNBONDING` (10 min, > `WINDOW`). A new request replaces the old one. Emit `WithdrawRequested` |
| `withdraw()` | After `UNBONDING`, and not within `WITHDRAW_LOCK` (1 h) of the last slash: pay out the requested amount, or what is left if slashed meanwhile. Emit `Withdrawn` |
| `submitBatch(Attestation[] calldata atts, bytes[] calldata sigs) returns (uint256 median, uint256 compensation)` | See below |
| `linkAgent(uint256 agentId)` | Link the caller to its ERC-8004 agent; requires `identityRegistry.ownerOf(agentId) == msg.sender`. Emit `AgentLinked` |
| `submitBatchWithFeedback(atts, sigs)` | `submitBatch`, then for each linked seller one `giveFeedback` on the Reputation Registry: tag1 `price-accuracy`, tag2 `verified`/`slashed`, value `10000 - deviationBps` (2 decimals, floored at 0). Opt-in: each feedback costs ~279k gas on Monad testnet. Each call is capped at `FEEDBACK_GAS` (400k) in try/catch; a failure only emits `FeedbackFailed` and never undoes a slash. Reverts with `InsufficientGasForFeedback` when too little gas is left, so `estimateGas` cannot pick a limit where feedback silently fails |
| `stakeOf(address)` | View helper for the dashboard |
| `hashAttestation`, `isValidAttestation`, `domainSeparator` | EIP-712 views; `isValidAttestation` never reverts (buyer can pre-check off-chain) |

Why unbonding: with an instant withdraw, a lying seller could pull its stake after signing and before the buyer submits; the batch would then revert ("seller not staked") and nobody would be slashed.

`submitBatch` rules, in order (revert with custom errors):

1. `atts.length >= MIN_SOURCES` (3) and `<= MAX_SOURCES` (5); `atts.length == sigs.length`.
2. All attestations have the same `productKey`, `buyer == msg.sender`, and timestamps not in the future and at most `WINDOW` (300 s) old (which also keeps them within `WINDOW` of each other).
3. Sellers are distinct; each has `stake >= MIN_STAKE`.
4. Each signature recovers to `att.seller` (OpenZeppelin `EIP712._hashTypedDataV4` + `ECDSA.recover`); each `(seller, nonce)` is unused, then marked used.
5. Compute the **median** on-chain: copy prices to memory, insertion sort (n ≤ 5), take the middle (for even n, the lower-middle).
6. For each seller: `deviationBps = |price - median| * 10000 / median`. If `deviationBps > THRESHOLD_BPS` (200): slash `SLASH_BPS` (1000 = 10%) of their stake, transfer it to `msg.sender`, emit `Slashed`. Otherwise increment `verifiedCount`.
7. Emit `BatchVerified(productKey, median, count)`.

Events:

```solidity
event Staked(address indexed seller, uint256 amount);
event WithdrawRequested(address indexed seller, uint256 amount, uint256 withdrawableAt);
event Withdrawn(address indexed seller, uint256 amount);
event BatchVerified(bytes32 indexed productKey, uint256 median, uint256 count);
event Slashed(address indexed seller, address indexed buyer, uint256 amount, uint256 deviationBps);
event AgentLinked(address indexed seller, uint256 indexed agentId);
event FeedbackFailed(address indexed seller, uint256 indexed agentId);
```

Errors (custom, with the index of the offending attestation where relevant): `BadSourceCount`, `LengthMismatch`, `MixedProduct`, `WrongBuyer`, `FutureTimestamp`, `StaleAttestation`, `DuplicateSeller`, `SellerNotStaked`, `BadSignature`, `NonceUsed`, `ZeroMedian`, plus `ZeroAmount`, `InsufficientStake`, `StakeLocked`, `NoPendingWithdrawal`, `StillUnbonding`, and for ERC-8004 `RegistriesMismatch`, `ERC8004Disabled`, `NotAgentOwner`, `InsufficientGasForFeedback`.

Gas (forge gas report): `submitBatch` ≈ 99k for an honest 3-source batch, up to ≈ 370k for 5 sources with slashing. `submitBatchWithFeedback` with 3 linked sellers ≈ 1.16M (measured on a Monad testnet fork). Always use `estimateGas` + 7.5%.

ERC-8004 facts (checked 2026-12-21): `giveFeedback(uint256 agentId, int128 value, uint8 valueDecimals, string tag1, string tag2, string endpoint, string feedbackURI, bytes32 feedbackHash)`; no signature from the agent is needed, but the agent's owner or operator may not rate itself (the deployed registry reverts with "Self-feedback not allowed"); agents are ERC-721 tokens registered with `register(string agentURI)`; agentId 0 exists. Fork tests: `forge test --fork-url https://testnet-rpc.monad.xyz --match-contract ERC8004ForkTest` (Foundry picks its Monad EVM from `--fork-url`; `vm.createSelectFork` inside a test fails).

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

### 6.7 Voice assistant (PR-7, optional, time-boxed)

A Turkish voice front end for the buyer agent, built on the **ElevenLabs Agents Platform**. It is a demo layer on top of the core flow: if it breaks, the demo still runs from the dashboard and terminal.

Flow: the user speaks in the dashboard's voice panel → the ElevenLabs agent understands the product and calls the **client tool** `get_verified_price({ query })` → the tool (running in the dashboard page) calls the dashboard route `POST /api/round` → that route calls the buyer agent's local API (`POST /round`) → the buyer pays three sellers over x402, verifies the signatures and calls `submitBatch` → the result goes back to the agent, which says the verified median price in TL, how many sellers agreed, and whether a seller was slashed and how much compensation the buyer received.

Verified facts (elevenlabs.io/docs/eleven-agents, checked 2026-12-19):
- Packages: `@elevenlabs/react` (1.26.6 installed; re-exports `@elevenlabs/client`). `useConversation({ clientTools })` must be used inside a `ConversationProvider`; `conversation.startSession({ signedUrl })` (or `agentId` for public agents, `conversationToken` for WebRTC). A client tool handler must return a `string` or `number`, so structured results are sent as JSON strings.
- Client tools: keys in `clientTools` must match the tool name on the agent (case-sensitive); the handler gets one object of the declared parameters; its return value is sent back to the agent. The tool must be declared with `expects_response: true` ("Wait for response") or the agent will not wait for the result. Tool JSON: `{ "type": "client", "name", "description", "expects_response", "parameters": { JSON schema } }`; tools are defined inline in `conversation_config.agent.prompt.tools` (what `pnpm voice:setup` does) or created with `POST /v1/convai/tools` and attached via `conversation_config.agent.prompt.tool_ids`. Client tool `response_timeout_secs` is 1 to 120 (default 20); we use 60.
- Private agent: the server calls `GET https://api.elevenlabs.io/v1/convai/conversation/get-signed-url?agent_id=...` with header `xi-api-key`; the response has `signed_url` (expires after 15 minutes). The API key never reaches the browser.
- Create agent: `POST https://api.elevenlabs.io/v1/convai/agents/create` with `conversation_config.agent.{ first_message, language, prompt.{ prompt, tool_ids } }` and `conversation_config.tts.model_id`; returns `agent_id`.
- Turkish: language `"tr"`. Use a multilingual TTS model (`eleven_v4_turbo`, the default, or `eleven_flash_v2_5` / `eleven_multilingual_v2`); `eleven_flash_v2` is English only.
- Resolved 2026-12-21 (ElevenLabs plugin references): standalone tools are created with `POST /v1/convai/tools`; we avoid it by defining the client tool inline when the agent is created. `connectionType` is not needed with `signedUrl` (WebSocket).

Rules:
- `ELEVENLABS_API_KEY` lives only in `.env` and is read only by server code (setup script, Next.js route handler). Never log it, never send it to the browser.
- The buyer's local API listens on `127.0.0.1` only; it spends the buyer's USDC and MON.
- Client tool results are not trusted for anything on-chain; all verification happens in the contract.
- Prompt the agent to speak prices in Turkish lira (kuruş ÷ 100), to say "doğrulanmış fiyat" only for the on-chain median, and to never claim lying is impossible (section 9).

### 6.8 Configuration (`shared/constants.ts`, `.env.example`)

```
MIN_SOURCES=3  MAX_SOURCES=5  WINDOW=300  THRESHOLD_BPS=200  SLASH_BPS=1000  UNBONDING=600  WITHDRAW_LOCK=3600
MIN_STAKE=10 USDC (atomic units per token decimals)
SELLER_PORTS=4001,4002,4003
RPC_URL=https://testnet-rpc.monad.xyz   CHAIN_ID=10143
FACILITATOR_URL=https://x402-facilitator.molandak.org   USDC_ADDRESS=0x534b2f3A21130d7a60830c2Df862319e593943A3
DEPLOYER_PK=  BUYER_PK=  SELLER_PK_1=  SELLER_PK_2=  SELLER_PK_3=
```

`pnpm wallets` creates `.env` and generates any empty keys (printing addresses only); `pnpm balances` shows MON and USDC per role. `shared/productKey.ts` builds product keys for both sellers and buyers.

The contract constants are compile-time; the TS constants must match them.

## 7. Team workflow

**`docs/PLAN.md` is the source of truth** for PR order, the commits inside each PR, dependencies, checkpoints and human-only steps. Nobody owns a folder: whoever is available claims the next PR whose dependencies are merged (draft PR or a note in the team chat) and finishes it.

Rules for you (the AI agent):
- Work on one PR at a time, on its branch, and make the commits listed for it in `docs/PLAN.md`, in order.
- Do not edit files that another open PR is changing. A change to `shared/` interfaces (Attestation, EIP-712 domain, function signatures, events) goes in its own small PR.
- Steps that need a human (faucets, CAPTCHAs, logins, making the repo public) are listed in `docs/PLAN.md`; stop and ask for them instead of working around them.

PR order (details and commits in `docs/PLAN.md`): PR-0 `chore/scaffold` → PR-1 `feat/contract-core` → PR-2 `feat/slashing` → PR-3 `feat/deploy` → PR-4 `feat/seller-agent` (can start right after PR-0) → PR-5 `feat/buyer-agent` → PR-6 `feat/dashboard` → PR-7 `feat/voice` (time-boxed) → PR-8 `docs/demo` → PR-9 `feat/erc8004` (stretch).

One branch per PR, rebase on `origin/main` before opening, squash merge, no direct pushes to `main`. Commit style: `feat(contracts): ...`, `feat(seller): ...`, `fix(dashboard): ...`. Never commit `.env`.

## 8. Cut plan (if behind schedule)

- If x402 is not working by T+2:45 (or after a 30-minute time box): replace it with a mocked payment step; keep signatures and slashing.
- If checkpoint 2 (end to end, liar slashed) slips past T+3:45: drop PR-7 (voice) and PR-9 (ERC-8004); replace the dashboard with explorer links and terminal output.
- If the dashboard is not live by T+4:15, drop PR-7 (voice). Voice is time-boxed to 35 minutes and frozen at T+4:40.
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
