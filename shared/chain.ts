import { monadTestnet } from "viem/chains";
import { DEFAULT_RPC_URL } from "./constants";

export { monadTestnet };

/** RPC URL from the environment, falling back to the public Monad testnet RPC. */
export function rpcUrl(): string {
  return process.env.RPC_URL || DEFAULT_RPC_URL;
}
