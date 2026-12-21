import type { LocalAccount } from "viem";
import { x402Client } from "@x402/core/client";
import { decodePaymentResponseHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import { X402_NETWORK } from "@fiyatmuhur/shared";

export type PaidResponse = {
  res: Response;
  /** Facilitator settlement, when the seller charged for the request. */
  settlement?: { transaction: string; amount?: string };
};

export type PayingFetch = (url: string) => Promise<PaidResponse>;

/**
 * fetch that answers a 402 by signing an EIP-3009 USDC authorization (gasless for the buyer) and retrying
 * with PAYMENT-SIGNATURE. With paid=false (cut plan) it is plain fetch.
 */
export function createPayingFetch(account: LocalAccount, paid: boolean, baseFetch: typeof fetch = fetch): PayingFetch {
  if (!paid) return async (url) => ({ res: await baseFetch(url) });
  const client = new x402Client().register(X402_NETWORK, new ExactEvmScheme(account));
  const payFetch = wrapFetchWithPayment(baseFetch, client);
  return async (url) => {
    const res = await payFetch(url);
    const header = res.headers.get("payment-response");
    if (!header) return { res };
    const s = decodePaymentResponseHeader(header);
    return { res, settlement: { transaction: s.transaction, amount: s.amount } };
  };
}
