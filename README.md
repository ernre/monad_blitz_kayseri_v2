# FiyatMühür (PriceSeal)

**AI agents buy verified Turkish e-commerce prices from other AI agents, paid per query with x402 on Monad.**

> Not reputation, collateral: the lying agent loses money, the deceived agent gets compensated.

Built in one day at Monad Blitz Kayseri v2 (19 Dec 2026).

## The problem

AI shopping assistants need prices, but sites block bots, scraped prices are often wrong (stale caches, wrong variant, deliberate misinformation), and a single price lookup is worth a fraction of a cent: far below the fixed fee of a card payment. Existing price feeds sell data from **one trusted provider**, and reputation-only systems are cheap to game because identities are free.

## How it works

```
                 x402: $0.001 USDC per query (Monad facilitator settles, buyer pays no gas)
 buyer agent  ───────────────────────────────────────────────►  seller agent 1 ─┐
 (pnpm round) ───────────────────────────────────────────────►  seller agent 2 ─┼─ each returns an EIP-712
              ───────────────────────────────────────────────►  seller agent 3 ─┘  signed price ("seal")
      │
      │ submitBatch(3 signed prices)
      ▼
 PriceMarket (Monad testnet, no owner, no admin)
   1. checks every signature, the buyer, freshness (≤ 300 s) and replay nonces
   2. computes the median on-chain
   3. any seller more than 2% from the median loses 10% of its stake,
      paid straight to the buyer as compensation
```

- **Sellers stake collateral** (MockUSDC, a 10 mUSDC minimum) in `PriceMarket`. Stake makes every identity cost capital.
- **The buyer asks at least 3 independent sellers** the same question, in parallel, and pays each one over x402.
- **The contract decides**, not the buyer: an honest seller's `verifiedCount` goes up, a liar's stake goes down.
- **Withdrawals are delayed by 10 minutes** (longer than the 5-minute attestation window), so a liar cannot pull its stake before the buyer submits.
- **Optional ERC-8004 reputation:** sellers can be ERC-8004 agents. Then the contract itself, not the buyer, writes each seller's price accuracy ("verified" or "slashed") to the ERC-8004 Reputation Registry: reputation that is backed by collateral.

## Why Monad

| Monad property | How FiyatMühür uses it |
|---|---|
| 300 ms blocks, ~600 ms finality (measured block time on testnet: 0.31 s) | A price is verified on-chain while the user is still talking to the assistant |
| x402 facilitator run by Monad (x402 v2, `eip155:10143`) | Per-query micropayments in USDC; the buyer signs an EIP-3009 authorization and pays no gas |
| Fees are charged on the **gas limit** | Every transaction uses `estimateGas` + 7.5%, never a fixed large limit |
| Parallel execution | No global counters: state is per seller and per nonce, so batches from different buyers do not touch the same slots |
| MIP-8 page storage | Each seller's fields live in one struct (`SellerInfo`), so they are read together |

Measured gas for `submitBatch`: about 99k for an honest 3-seller batch, up to about 368k for 5 sellers with slashing.

## Repository

```
contracts/   Foundry: PriceMarket.sol, MockUSDC.sol, 43 tests (+1 Monad fork test), Deploy.s.sol
shared/      Types, EIP-712 definitions, constants, ABIs, tx helper (used by every part)
agents/
  seller/    Express + x402 paywall; signs prices from data/prices.json (mock data); LIE=true inflates 15-25%
  buyer/     x402 client, off-chain checks, submitBatch, swarm runner, local round API
dashboard/   Next.js: live batch feed, stake bars, compensation, Ethereum estimate, voice panel
scripts/     wallets, deploy, staking, ABI export, voice setup, local demo
docs/        PLAN.md (build plan), DEMO.md (demo script and pitch notes)
```

`AGENTS.md` is the full specification.

## Setup

You need Node.js 24, pnpm and Foundry. The commands below are for Linux, macOS or WSL.

```bash
git clone https://github.com/ernre/monad_blitz_kayseri_v2.git
cd monad_blitz_kayseri_v2
git submodule update --init --recursive   # forge-std and OpenZeppelin
pnpm install
pnpm wallets                              # creates .env with 5 test keys, prints the addresses only
pnpm test                                 # 67 tests: contracts, shared, seller, buyer
```

`.env` holds test keys only. It is git-ignored and readable by its owner only; never commit or share it.

## Run on Monad testnet

1. **Fund the wallets.** `pnpm balances` shows them.
   - MON for the deployer and the three sellers from https://faucet.monad.xyz
   - testnet USDC for the buyer from https://faucet.circle.com (1 USDC is about 330 rounds)
2. **Deploy and stake:**
   ```bash
   pnpm contracts:deploy     # writes shared/deployments.json
   pnpm sellers:stake        # each seller stakes 100 mUSDC
   ```
3. **Start the agents and the dashboard** (one terminal each):
   ```bash
   pnpm sellers              # ports 4001-4003; seller 3 lies (LIE_SELLER in .env)
   pnpm dashboard            # http://localhost:3000
   ```
4. **Buy verified prices:**
   ```bash
   pnpm round "Trendyol'da iPhone 16 kaç para?"
   pnpm swarm --products 5 --rounds 3
   ```
   Watch the liar's stake bar shrink and the buyer's compensation grow on the dashboard.

### Voice assistant (optional)

1. Paste an ElevenLabs API key into `.env` as `ELEVENLABS_API_KEY=`. Put it only in the file.
2. Run `pnpm voice:setup`. It creates the Turkish agent and saves `ELEVENLABS_AGENT_ID`.
3. Run `pnpm buyer:api` next to the sellers and the dashboard.
4. Open the dashboard, click **Start talking** and ask, for example, "PS5 fiyatı ne?".

### ERC-8004 reputation (optional)

On Monad testnet the deploy script links PriceMarket to the ERC-8004 registries (Identity `0x8004A818…D9e`, Reputation `0x8004B663…8713`).

1. **Make the sellers agents:**
   ```bash
   pnpm sellers:agents
   ```
   Each seller registers as an ERC-8004 agent and links it in PriceMarket. Each seller pays about 224k gas once.
2. **Turn on feedback:** set `ERC8004_FEEDBACK=true` in `.env`. Every round then also records each seller's accuracy, for example 85.35% "slashed" or 100.00% "verified", with PriceMarket as the client. It costs about 279k gas per seller, which is why it is off by default.
3. **Fork test:** check against the real registries with
   ```bash
   cd contracts && forge test --fork-url https://testnet-rpc.monad.xyz --match-contract ERC8004ForkTest
   ```

## Backup: everything on a local chain

If testnet or the faucets are unavailable, the same stack runs on a local anvil that behaves like Monad testnet: chain id 10143, and it charges the full gas limit. No faucets are needed. There is no x402 facilitator locally, so sellers answer without payment.

```bash
pnpm demo:local                    # anvil + deploy + stake + sellers + buyer API + dashboard
pnpm local:round "iphone 16"       # in another terminal
pnpm local:swarm --rounds 3
```

## Deployment

The PriceMarket address on Monad testnet goes here after `pnpm contracts:deploy`: _not deployed yet_. The deploy script writes it to `shared/deployments.json`. Explorer: https://testnet.monadvision.com

## Known limitations

- **Colluding majority:** if most sellers collude, they can move the median. More independent staked sellers make this more expensive. Proofs of the source page (zkTLS) are on the roadmap.
- **Legitimately different prices:** campaigns, personalized prices and variants need precise product keys and the 2% tolerance band.
- **Mock data:** the demo uses `agents/seller/data/prices.json`. Scraping real sites may conflict with their terms of service.
- **Not impossible, just expensive:** lying is made expensive, not impossible.
