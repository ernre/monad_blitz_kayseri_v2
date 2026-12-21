// One server-side reader of PriceMarket events, shared by every open dashboard tab.
// Monad testnet RPC: at most 101 blocks per eth_getLogs and 20 requests/s, so logs are read in 100-block
// chunks (catch-up from deployBlock, then the new blocks every second) and the browser only polls us.
import "server-only";
import { createPublicClient, getAddress, http, parseEventLogs, type Address, type PublicClient } from "viem";
import { MIN_STAKE, monadTestnet, type Deployments } from "@fiyatmuhur/shared";
import { priceMarketAbi } from "@fiyatmuhur/shared/abi";
import { loadCatalogNames, rpcUrl, sellerUrls } from "./config";
import type { BatchRow, DashboardState, SellerRow } from "./state";

const CHUNK = 100n; // blocks per eth_getLogs (Monad testnet limit is 101)
const TICK_MS = 1000;
const MAX_CHUNKS_PER_TICK = 40; // catch-up pace: ~10 rps, leaves room for the buyer on the same RPC
const KEEP_BATCHES = 50;

type Seller = {
  stake: bigint;
  peak: bigint;
  verified: number;
  slashed: number;
  slashedTotal: bigint;
  agentId?: bigint;
};

class Indexer {
  readonly client: PublicClient;
  cursor: bigint; // last block fully read
  latest = 0n;
  batches: BatchRow[] = [];
  batchCount = 0;
  sellers = new Map<Address, Seller>();
  labels = new Map<Address, string>();
  compensation = 0n;
  slashCount = 0;
  blockTime?: number;
  error?: string;
  lastOk = 0;
  private names = loadCatalogNames();
  private pendingSlashes = new Map<string, BatchRow["slashes"]>();
  private ticks = 0;

  constructor(readonly d: Deployments) {
    this.client = createPublicClient({ chain: monadTestnet, transport: http(rpcUrl(), { retryCount: 1 }) });
    this.cursor = BigInt(d.deployBlock) - 1n;
    void this.loop();
  }

  private async loop() {
    for (;;) {
      const t0 = Date.now();
      try {
        await this.tick();
        this.error = undefined;
        this.lastOk = Date.now();
      } catch (err) {
        this.error = err instanceof Error ? (err as { shortMessage?: string }).shortMessage ?? err.message : String(err);
      }
      await sleep(Math.max(0, TICK_MS - (Date.now() - t0)));
    }
  }

  private async tick() {
    this.ticks++;
    this.latest = await this.client.getBlockNumber();
    for (let i = 0; i < MAX_CHUNKS_PER_TICK && this.cursor < this.latest; i++) {
      const from = this.cursor + 1n;
      const to = from + CHUNK - 1n < this.latest ? from + CHUNK - 1n : this.latest;
      const logs = await this.client.getLogs({ address: this.d.priceMarket, fromBlock: from, toBlock: to });
      await this.apply(parseEventLogs({ abi: priceMarketAbi, logs }));
      this.cursor = to;
      if (i > 0) await sleep(80);
    }
    if (this.synced()) await this.readSellers();
    if (this.ticks % 10 === 1) await Promise.all([this.measureBlockTime(), this.readLabels()]);
  }

  private async apply(events: ReturnType<typeof parseEventLogs<typeof priceMarketAbi>>) {
    const newBatches: BatchRow[] = [];
    for (const e of events) {
      switch (e.eventName) {
        case "Staked": {
          const s = this.seller(e.args.seller);
          s.stake += e.args.amount;
          if (s.stake > s.peak) s.peak = s.stake;
          break;
        }
        case "Withdrawn":
          this.seller(e.args.seller).stake -= e.args.amount;
          break;
        case "Slashed": {
          const s = this.seller(e.args.seller);
          s.stake -= e.args.amount;
          s.slashed++;
          s.slashedTotal += e.args.amount;
          this.compensation += e.args.amount;
          this.slashCount++;
          const list = this.pendingSlashes.get(e.transactionHash) ?? [];
          list.push({
            seller: getAddress(e.args.seller),
            amount: e.args.amount.toString(),
            deviationBps: Number(e.args.deviationBps),
          });
          this.pendingSlashes.set(e.transactionHash, list);
          break;
        }
        case "BatchVerified": {
          const key = e.args.productKey.toLowerCase();
          newBatches.push({
            tx: e.transactionHash,
            block: Number(e.blockNumber),
            productKey: e.args.productKey,
            product: this.names[key],
            median: e.args.median.toString(),
            count: Number(e.args.count),
            // Slashed is emitted before BatchVerified in the same transaction.
            slashes: this.pendingSlashes.get(e.transactionHash) ?? [],
          });
          this.pendingSlashes.delete(e.transactionHash);
          this.batchCount++;
          break;
        }
      }
    }
    if (!newBatches.length) return;
    // Timestamps only for what will be shown.
    const shown = newBatches.slice(-KEEP_BATCHES);
    const blocks = [...new Set(shown.map((b) => b.block))];
    const times = new Map(
      await Promise.all(
        blocks.map(async (n) => [n, Number((await this.client.getBlock({ blockNumber: BigInt(n) })).timestamp)] as const),
      ),
    );
    for (const b of shown) b.timestamp = times.get(b.block);
    // Real cost of each shown batch, for the Ethereum comparison.
    await Promise.all(
      shown.map(async (b) => {
        const r = await this.client.getTransactionReceipt({ hash: b.tx as `0x${string}` });
        b.gasUsed = r.gasUsed.toString();
        b.gasPrice = r.effectiveGasPrice.toString();
      }),
    );
    this.batches = [...shown.reverse(), ...this.batches].slice(0, KEEP_BATCHES);
  }

  private seller(a: Address): Seller {
    const k = getAddress(a);
    let s = this.sellers.get(k);
    if (!s) this.sellers.set(k, (s = { stake: 0n, peak: 0n, verified: 0, slashed: 0, slashedTotal: 0n }));
    return s;
  }

  /** Authoritative stake and counters from storage (events alone cannot give verifiedCount). */
  private async readSellers() {
    await Promise.all(
      [...this.sellers.entries()].map(async ([addr, s]) => {
        const [stake, , verifiedCount, slashedCount, , hasAgent, , agentId] = await this.client.readContract({
          address: this.d.priceMarket,
          abi: priceMarketAbi,
          functionName: "sellers",
          args: [addr],
        });
        s.stake = stake;
        if (stake > s.peak) s.peak = stake;
        s.verified = Number(verifiedCount);
        s.slashed = Number(slashedCount);
        s.agentId = hasAgent ? agentId : undefined;
      }),
    );
  }

  private async measureBlockTime() {
    // Over the last 100 blocks (fewer on a young local chain); timestamps are whole seconds.
    const span = this.latest - 1n < 100n ? this.latest - 1n : 100n;
    if (span < 10n) return;
    const [a, b] = await Promise.all([
      this.client.getBlock({ blockNumber: this.latest - span }),
      this.client.getBlock({ blockNumber: this.latest }),
    ]);
    this.blockTime = Number(b.timestamp - a.timestamp) / Number(span);
  }

  /** "Seller n" for addresses served by the local seller agents (their free /health endpoint). */
  private async readLabels() {
    await Promise.all(
      sellerUrls().map(async (url) => {
        try {
          const res = await fetch(`${url}/health`, { signal: AbortSignal.timeout(1500), cache: "no-store" });
          const h = (await res.json()) as { seller: string; index?: number };
          this.labels.set(getAddress(h.seller), h.index ? `Seller ${h.index}` : url);
        } catch {
          // seller agent not running: keep the address only
        }
      }),
    );
  }

  synced() {
    return this.latest > 0n && this.cursor >= this.latest - 2n;
  }

  snapshot(): Partial<DashboardState> {
    const sellers: SellerRow[] = [...this.sellers.entries()]
      .map(([address, s]) => ({
        address,
        label: this.labels.get(address),
        stake: s.stake.toString(),
        peakStake: s.peak.toString(),
        verifiedCount: s.verified,
        agentId: s.agentId?.toString(),
        slashedCount: s.slashed,
        slashedTotal: s.slashedTotal.toString(),
      }))
      .sort((a, b) => (a.label ?? a.address).localeCompare(b.label ?? b.address));
    const stale = this.lastOk && Date.now() - this.lastOk > 10_000;
    return {
      status: this.error && (stale || !this.lastOk) ? "error" : this.synced() ? "live" : "syncing",
      error: this.error,
      latestBlock: Number(this.latest),
      syncedBlock: Number(this.cursor),
      blockTime: this.blockTime,
      batches: this.batches,
      batchCount: this.batchCount,
      sellers,
      compensationTotal: this.compensation.toString(),
      slashCount: this.slashCount,
      minStake: MIN_STAKE.toString(),
    };
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Survive Next.js dev reloads: one indexer per deployed contract for the whole process.
const g = globalThis as unknown as { __fmIndexer?: Indexer };

export function getIndexer(d: Deployments): Indexer {
  if (!g.__fmIndexer || g.__fmIndexer.d.priceMarket !== d.priceMarket) g.__fmIndexer = new Indexer(d);
  return g.__fmIndexer;
}
