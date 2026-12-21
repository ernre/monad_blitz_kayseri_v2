# Demo script and pitch notes

Target: **3 minutes of demo**, then questions. Judging is 80% jury (Monad Foundation and partners), 20% audience.

Numbers in `[brackets]` come from the testnet swarm: fill them in after you run it (step 5 of the checklist). Do not quote numbers we have not measured.

## Before going on stage (checklist)

1. **Repo is public** (H4) and the README shows the deployed PriceMarket address.
2. **Wallets funded:** `pnpm balances` shows MON for the deployer and sellers, and USDC for the buyer.
3. **Deployed and staked:** `pnpm contracts:deploy`, then `pnpm sellers:stake`. Open the contract on https://testnet.monadvision.com in a browser tab.
4. **Terminals open and running:**
   - Terminal A: `pnpm sellers`
   - Terminal B: `pnpm dashboard`, then open http://localhost:3000
   - Terminal C: `pnpm buyer:api` (only for voice)
   - Terminal D: empty, for `pnpm round` and `pnpm swarm`
5. **Rehearse once:** `pnpm swarm --products 5 --rounds 1`. Write down the numbers below. Then re-stake so the liar's bar starts full again: run `pnpm sellers:stake`; it tops each seller back up to 100.
6. **Voice (optional):** run `pnpm voice:setup` once, allow the microphone, and test one question. Use a headset or a quiet spot (H6).
7. **Backup ready:** a recorded video of a full run (H4). The local stack (`pnpm demo:local`) has been tested on this laptop.

Numbers from the rehearsal swarm:

| Metric | Value |
|---|---|
| avg time for 3 paid seller queries | `[ ] ms` |
| avg finality (submitBatch sent → receipt) | `[ ] ms` |
| measured block time | `[ ] s` (≈ 0.31 s when checked) |
| cost per query | $0.001 USDC (×3 sellers per verified price) |
| gas per batch | ≈ 99k honest, ≈ 250k with a slash (measured locally) |

## Demo (about 3 minutes)

**0:00 Problem (20 s).** AI shopping assistants need prices. Sites block bots, scraped prices are often wrong, and one price lookup is worth a fraction of a cent, far below a card fee. Who do you trust, and how do you pay?

**0:20 Idea (20 s).** Agents sell prices to agents, each query is paid with x402 on Monad, and every price is signed. The buyer asks three independent sellers. A contract on Monad checks them, takes the median, and **the seller who lies loses part of its stake, which goes to the buyer**. Not reputation: collateral.

**0:40 Live round (60 s).** In terminal D:

```bash
pnpm round "Trendyol'da iPhone 16 kaç para?"
```

Point at the output as it appears:
1. Three sellers were paid over x402: real USDC on Monad testnet, gasless for the buyer.
2. Every answer is an EIP-712 signature, checked before anything is sent.
3. One seller quotes about 20% too high.
4. `submitBatch` confirms in `[ ] ms`. The contract computes the median on-chain and slashes the liar.
5. The buyer receives the slashed stake as compensation.

Switch to the dashboard: the round is in the live feed, the liar's bar dropped, and the compensation counter went up. Click the tx link to show it on the explorer.

**1:40 Scale (40 s).** In terminal D:

```bash
pnpm swarm --products 5 --rounds 2
```

Let the dashboard run: verified prices stream in, and the liar's bar shrinks with every lie. Say that once the liar's stake falls below the minimum, it is out of the market and buyers stop paying it. Point at the "If this ran on Ethereum" panel: same batches, ~12 s blocks. It is labelled as an estimate.

**2:20 Voice (30 s, optional).** On the dashboard, click **Start talking** and ask "PS5 fiyatı ne?". The assistant pays three sellers, the contract verifies, and it answers in Turkish with the verified price and who was slashed. If voice misbehaves, skip it: the core demo is already done.

**2:50 Close (10 s).** "Not reputation, collateral: the lying agent loses money, the deceived agent gets compensated. Built on Monad because verification has to be as fast and as cheap as the question."

## If something breaks

| Problem | Do this |
|---|---|
| A round fails on testnet (RPC, faucet balance) | Run it again once. If it fails again, play the backup video and keep talking |
| x402 or the facilitator is down | Set `NO_PAYMENT=true` in `.env` (sellers and buyer both read it), restart `pnpm sellers` and `pnpm buyer:api` (cut plan). Signatures and slashing still work. Say it out loud |
| Testnet is unusable | `pnpm demo:local`, then `pnpm local:round` / `pnpm local:swarm`: the same flow on a local chain that charges gas like Monad. Say that it is local |
| Voice fails | Skip it; it is a layer on top of the same round |
| Liar's stake already too low after rehearsals | `pnpm sellers:stake` tops it back up to 100 |

## Pitch notes

**One sentence:** a market where AI agents buy signed prices from other agents, pay per query with x402, and a Monad contract slashes the agent that lies.

**Why now**
- Agents increasingly shop and compare prices for users.
- Sites block AI crawlers by default and are moving to pay-per-use.
- Micropayments only work with stablecoins and agent-native payments: x402, which Monad supports with its own facilitator.

**What is different**
- Competitors sell from **one trusted provider**. We cross-check **independent** sources on-chain and attach an **economic penalty** to lying.
- Reputation systems are Sybil-prone because identities are free. Stake makes every identity cost capital.
- **We plug into ERC-8004 instead of competing with it** (optional, `pnpm sellers:agents` + `ERC8004_FEEDBACK=true`). Sellers are ERC-8004 agents, and the *contract* writes their price accuracy to the ERC-8004 Reputation Registry after verifying and slashing. That makes it reputation nobody can fake, because it is backed by collateral. Cost: ~279k gas per seller per round, so it is opt-in.

**Why Monad**
- 300 ms blocks, so verification fits in a conversation.
- Low fees, so a verified price can cost cents, not dollars.
- The x402 facilitator is run by Monad.
- The design respects Monad's rules:
  - fees on the gas limit, so we estimate gas + 7.5%
  - parallel execution, so no global counters
  - MIP-8, so one struct per seller
- No admin keys at all, as the answer to the 2026 admin-key exploits in the ecosystem.

**Vision (do not overclaim; not built today)**
- **Price history:** a verified price history for Türkiye.
- **Price protection:** products that refund users when prices drop (the team's other project, CashDiff).
- **Discount law:** sellers proving they follow it. Turkish law requires discounts to be computed from the lowest price of the previous 30 days.
- **Other data:** the same architecture works for FX and gold rates, fuel prices and tickets.

## Likely questions

- **"What if most sellers collude?"** They can move the median: that is our main known limitation. Defences: more independent staked sellers, making collusion more expensive; and proofs of the source page (zkTLS) on the roadmap. We say "lying is made expensive", never "impossible".
- **"What if prices are legitimately different?"** The product key is precise (site, product code and variant), and there is a 2% tolerance band. Campaigns and personalized prices are a real limitation.
- **"Can a liar withdraw its stake before being slashed?"** No. Withdrawals wait 10 minutes, longer than the 5-minute window in which an attestation can be submitted, and the stake stays slashable while it waits. After a slash, withdrawals are locked for an hour.
- **"Can someone reuse another buyer's signed prices to collect compensation?"** No. Each attestation names its buyer, and the contract only accepts it from that buyer. Each seller nonce can be used once.
- **"Is the data real?"** The prices are mock data (`agents/seller/data/prices.json`). Live scraping may conflict with sites' terms of service; the protocol does not care where the seller gets its price.
- **"Why x402 and not an API key?"** No accounts, no billing relationship, pay per request in stablecoins. Agents can buy from agents they have never met.
- **"Who can change the contract?"** Nobody. It has no owner, no admin, no pause and no upgrade path. Every parameter is a constant.
