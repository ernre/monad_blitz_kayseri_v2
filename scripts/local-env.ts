// Environment of the local backup stack (pnpm demo:local). These win over .env because dotenv never
// overrides variables that are already set.
export const LOCAL_RPC = "http://127.0.0.1:8545";

export const LOCAL_ENV = {
  RPC_URL: LOCAL_RPC,
  DEPLOYMENTS_FILE: "shared/deployments.local.json",
  // There is no x402 facilitator for a local chain: sellers answer without payment.
  NO_PAYMENT: "true",
} as const;
