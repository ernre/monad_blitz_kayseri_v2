import type { Request, RequestHandler } from "express";
import { getAddress, parseUnits, type Address } from "viem";
import { paymentMiddleware, x402ResourceServer } from "@x402/express";
import { HTTPFacilitatorClient, type FacilitatorClient } from "@x402/core/server";
import { decodePaymentSignatureHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/server";
import {
  FACILITATOR_URL,
  PRICE_PER_QUERY_USD,
  USDC_DECIMALS,
  USDC_TESTNET,
  X402_NETWORK,
} from "@fiyatmuhur/shared";

export type PaywallOptions = {
  payTo: Address;
  /** Defaults to the Monad x402 facilitator (FACILITATOR_URL env, else the shared constant). */
  facilitator?: FacilitatorClient;
  priceUsd?: string;
};

/**
 * x402 v2 paywall for GET /price: 402 + PAYMENT-REQUIRED without a payment; with PAYMENT-SIGNATURE the
 * middleware verifies via the facilitator, runs the handler with its response held back, settles, and only
 * then sends the 200 (plus PAYMENT-RESPONSE). A handler status >= 400 is sent without settling.
 * Proof of payment is the facilitator's settle response, never an on-chain Transfer event.
 */
export function createPaywall(opts: PaywallOptions): RequestHandler {
  const facilitator =
    opts.facilitator ?? new HTTPFacilitatorClient({ url: process.env.FACILITATOR_URL || FACILITATOR_URL });
  const server = new x402ResourceServer(facilitator).register(X402_NETWORK, new ExactEvmScheme());

  // Pin the asset instead of relying on the library's default-asset table.
  const amount = parseUnits(opts.priceUsd ?? PRICE_PER_QUERY_USD, USDC_DECIMALS).toString();
  const routes = {
    "GET /price": {
      accepts: {
        scheme: "exact",
        network: X402_NETWORK,
        payTo: opts.payTo,
        price: { asset: USDC_TESTNET, amount, extra: { name: "USDC", version: "2" } },
        maxTimeoutSeconds: 60,
      },
      description: "EIP-712 signed price attestation (FiyatMühür)",
      mimeType: "application/json",
    },
  };
  return paymentMiddleware(routes, server) as RequestHandler;
}

/**
 * The address that signed the x402 payment on this request. Only meaningful after the paywall has verified
 * the PAYMENT-SIGNATURE header (i.e. inside the protected handler).
 */
export function payerOf(req: Request): Address | undefined {
  const header = req.header("payment-signature");
  if (!header) return undefined;
  try {
    const payload = decodePaymentSignatureHeader(header).payload as {
      authorization?: { from?: string };
      permit2Authorization?: { from?: string };
    };
    const from = payload.authorization?.from ?? payload.permit2Authorization?.from;
    return from ? getAddress(from) : undefined;
  } catch {
    return undefined;
  }
}
