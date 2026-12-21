import { getAddress, verifyTypedData, type Address, type Hex } from "viem";
import {
  CHAIN_ID,
  attestationFromJSON,
  attestationTypedData,
  type SignedAttestation,
  type SignedAttestationJSON,
} from "@fiyatmuhur/shared";
import type { PayingFetch } from "./pay";

export type Quote =
  | { url: string; ok: true; signed: SignedAttestation; ms: number; paymentTx?: string }
  | { url: string; ok: false; error: string; ms: number; paymentTx?: string };

/** Asks every seller in parallel, then checks each answer off-chain before anything is submitted. */
export async function queryAll(params: {
  urls: readonly string[];
  productKey: Hex;
  buyer: Address;
  market: Address;
  pay: PayingFetch;
}): Promise<Quote[]> {
  return Promise.all(params.urls.map((url) => queryOne(url, params)));
}

async function queryOne(
  url: string,
  p: { productKey: Hex; buyer: Address; market: Address; pay: PayingFetch },
): Promise<Quote> {
  const t0 = performance.now();
  const ms = () => Math.round(performance.now() - t0);
  let paymentTx: string | undefined;
  try {
    const { res, settlement } = await p.pay(`${url}/price?productKey=${p.productKey}&buyer=${p.buyer}`);
    paymentTx = settlement?.transaction;
    if (!res.ok) return { url, ok: false, error: `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`, ms: ms(), paymentTx };
    const body = (await res.json()) as SignedAttestationJSON;
    const attestation = attestationFromJSON(body.attestation);
    const problem = await check(attestation, body.signature, p);
    if (problem) return { url, ok: false, error: problem, ms: ms(), paymentTx };
    return { url, ok: true, signed: { attestation, signature: body.signature }, ms: ms(), paymentTx };
  } catch (err) {
    return { url, ok: false, error: err instanceof Error ? err.message : String(err), ms: ms(), paymentTx };
  }
}

/** Off-chain version of what submitBatch will check; returns a reason or null. */
async function check(
  a: SignedAttestation["attestation"],
  signature: Hex,
  p: { productKey: Hex; buyer: Address; market: Address },
): Promise<string | null> {
  if (a.productKey !== p.productKey) return "answered a different product";
  if (getAddress(a.buyer) !== getAddress(p.buyer)) return "attestation is for another buyer";
  const ok = await verifyTypedData({
    ...attestationTypedData(p.market, a, CHAIN_ID),
    address: a.seller,
    signature,
  });
  return ok ? null : "signature does not match the seller";
}
