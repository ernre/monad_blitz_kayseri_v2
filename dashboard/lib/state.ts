// JSON shape served by /api/state. bigints travel as decimal strings.

export type SellerRow = {
  address: string;
  /** "Seller 2" when a seller agent at SELLER_URLS answered /health with this address. */
  label?: string;
  stake: string;
  /** Highest stake seen, for the bar's 100%. */
  peakStake: string;
  verifiedCount: number;
  slashedCount: number;
  slashedTotal: string;
  /** ERC-8004 agent linked in PriceMarket, if any. */
  agentId?: string;
};

export type BatchRow = {
  tx: string;
  block: number;
  timestamp?: number;
  productKey: string;
  product?: string;
  median: string;
  count: number;
  slashes: { seller: string; amount: string; deviationBps: number }[];
  /** From the receipt. On Monad gasUsed is the full gas limit (charged on the limit). */
  gasUsed?: string;
  gasPrice?: string;
};

export type DashboardState = {
  status: "not-deployed" | "syncing" | "live" | "error";
  error?: string;
  chainId: number;
  rpc: "monad-testnet" | "local" | "custom";
  explorer?: string;
  priceMarket?: string;
  stakeToken?: string;
  deployBlock?: number;
  latestBlock?: number;
  syncedBlock?: number;
  /** Seconds per block, measured over recent blocks. */
  blockTime?: number;
  batches: BatchRow[];
  batchCount: number;
  sellers: SellerRow[];
  compensationTotal: string;
  slashCount: number;
  /** PriceMarket.MIN_STAKE: below it a seller can no longer take part. */
  minStake?: string;
  updatedAt: number;
};
