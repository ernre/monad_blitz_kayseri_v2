import { randomBytes } from "node:crypto";
import type { Address } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import {
  attestationToJSON,
  attestationTypedData,
  type Attestation,
  type SignedAttestationJSON,
} from "@fiyatmuhur/shared";
import type { CatalogEntry } from "./catalog";

/**
 * Seconds to backdate timestamps. The contract rejects timestamps ahead of the block time, and a laptop
 * clock can run slightly ahead of the chain. 2 s still leaves ~298 s of the 300 s window.
 */
export const CLOCK_SKEW_SECONDS = 2n;

/** Random 128-bit nonce: unique per seller without storing state. */
export function newNonce(): bigint {
  return BigInt(`0x${randomBytes(16).toString("hex")}`);
}

export async function signPrice(params: {
  account: PrivateKeyAccount;
  market: Address;
  chainId: number;
  entry: CatalogEntry;
  price: bigint;
  buyer: Address;
}): Promise<SignedAttestationJSON> {
  const attestation: Attestation = {
    productKey: params.entry.productKey,
    price: params.price,
    timestamp: BigInt(Math.floor(Date.now() / 1000)) - CLOCK_SKEW_SECONDS,
    seller: params.account.address,
    buyer: params.buyer,
    nonce: newNonce(),
  };
  const signature = await params.account.signTypedData(
    attestationTypedData(params.market, attestation, params.chainId),
  );
  return { attestation: attestationToJSON(attestation), signature };
}
