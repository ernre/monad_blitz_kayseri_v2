// Values shared by the contract, agents and dashboard.
// The protocol values below are compile-time constants in PriceMarket.sol and must match it.

// --- Network (Monad testnet, verified 2026-12-19) ---
export const CHAIN_ID = 10143;
export const X402_NETWORK = "eip155:10143" as const;
export const DEFAULT_RPC_URL = "https://testnet-rpc.monad.xyz";
export const EXPLORER_URL = "https://testnet.monadvision.com";

// --- x402 payments ---
export const FACILITATOR_URL = "https://x402-facilitator.molandak.org";
/** Testnet USDC used for x402 payments (EIP-712 domain name "USDC", version "2"). */
export const USDC_TESTNET = "0x534b2f3A21130d7a60830c2Df862319e593943A3" as const;
export const USDC_DECIMALS = 6;
/** Price of one seller query, in USD. */
export const PRICE_PER_QUERY_USD = "0.001";

// --- Protocol (must match PriceMarket.sol) ---
export const MIN_SOURCES = 3;
export const MAX_SOURCES = 5;
/** Max spread between attestation timestamps in a batch, and max age. */
export const WINDOW_SECONDS = 300;
/** A seller is slashed when |price - median| / median exceeds this (200 = 2%). */
export const THRESHOLD_BPS = 200;
/** Share of a slashed seller's stake paid to the buyer (1000 = 10%). */
export const SLASH_BPS = 1000;
/** Stake token (MockUSDC) decimals. */
export const STAKE_DECIMALS = 6;
/** Minimum stake to take part in a batch: 10 tokens. */
export const MIN_STAKE = 10n * 10n ** BigInt(STAKE_DECIMALS);
/** Stake cannot be withdrawn for this long after the seller was last slashed. */
export const WITHDRAW_LOCK_SECONDS = 3600;
/** Delay between requestWithdraw and withdraw; the stake stays slashable meanwhile (> WINDOW_SECONDS). */
export const UNBONDING_SECONDS = 600;

// --- Agents ---
export const SELLER_PORTS = [4001, 4002, 4003] as const;
/** The lying seller inflates prices by a random amount in this range (percent). */
export const LIE_MIN_PCT = 15;
export const LIE_MAX_PCT = 25;
/** Monad charges the gas limit, so estimate and add only a small buffer (750 = 7.5%). */
export const GAS_BUFFER_BPS = 750;
