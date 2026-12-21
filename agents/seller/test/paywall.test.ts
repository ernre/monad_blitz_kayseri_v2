// End-to-end x402 flow against a fake facilitator: real @x402 server middleware + real @x402 client
// (EIP-3009 signing), no network and no funds needed.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import { getAddress, verifyTypedData, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { FacilitatorClient } from "@x402/core/server";
import { decodePaymentRequiredHeader, decodePaymentResponseHeader } from "@x402/core/http";
import { x402Client } from "@x402/core/client";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment } from "@x402/fetch";
import {
  CHAIN_ID,
  USDC_TESTNET,
  X402_NETWORK,
  attestationFromJSON,
  attestationTypedData,
  type SignedAttestationJSON,
} from "@fiyatmuhur/shared";
import { createApp } from "../src/app";
import { loadCatalog } from "../src/catalog";
import { createPaywall, payerOf } from "../src/paywall";

const market = "0x00000000000000000000000000000000000f1a70" as const;
const seller = privateKeyToAccount(generatePrivateKey());
const buyer = privateKeyToAccount(generatePrivateKey());
const catalog = loadCatalog();
const [first] = [...catalog.values()];

type Call = { kind: "verify" | "settle"; from?: string; to?: string; value?: string; asset?: string };
const calls: Call[] = [];
let settleOk = true;

function record(kind: Call["kind"], payload: { payload: Record<string, unknown> }, req: { asset: string }): Call {
  const auth = (payload.payload as { authorization?: { from: string; to: string; value: string } }).authorization;
  const c = { kind, from: auth?.from, to: auth?.to, value: auth?.value, asset: req.asset };
  calls.push(c);
  return c;
}

const fakeFacilitator: FacilitatorClient = {
  async getSupported() {
    return { kinds: [{ x402Version: 2, scheme: "exact", network: X402_NETWORK }], extensions: [], signers: {} };
  },
  async verify(payload, requirements) {
    const c = record("verify", payload, requirements);
    return { isValid: true, payer: c.from };
  },
  async settle(payload, requirements) {
    const c = record("settle", payload, requirements);
    return settleOk
      ? { success: true, transaction: `0x${"ab".repeat(32)}`, network: X402_NETWORK, payer: c.from }
      : { success: false, errorReason: "insufficient_funds", transaction: "", network: X402_NETWORK };
  },
} as FacilitatorClient;

let base = "";
let close: () => void;
const client = new x402Client().register(X402_NETWORK, new ExactEvmScheme(buyer));
const payFetch = wrapFetchWithPayment(fetch, client);
const url = (who: string = buyer.address) => `${base}/price?productKey=${first!.productKey}&buyer=${who}`;

before(async () => {
  const app = createApp({
    account: seller,
    market,
    chainId: CHAIN_ID,
    catalog,
    quote: (e) => e.priceKurus,
    paywall: createPaywall({ payTo: seller.address, facilitator: fakeFacilitator }),
    payer: payerOf,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
after(() => close());
beforeEach(() => {
  calls.length = 0;
  settleOk = true;
});

test("unpaid request gets 402 with the Monad testnet USDC requirements", async () => {
  const res = await fetch(url());
  assert.equal(res.status, 402);
  const required = decodePaymentRequiredHeader(res.headers.get("payment-required")!);
  assert.equal(required.x402Version, 2);
  const [req] = required.accepts;
  assert.equal(req!.scheme, "exact");
  assert.equal(req!.network, "eip155:10143");
  assert.equal(getAddress(req!.asset), getAddress(USDC_TESTNET));
  assert.equal(req!.amount, "1000"); // $0.001 at 6 decimals
  assert.equal(getAddress(req!.payTo), seller.address);
  assert.deepEqual({ name: req!.extra?.name, version: req!.extra?.version }, { name: "USDC", version: "2" });
  assert.equal(calls.length, 0);
});

test("paid request is verified, settled, then answered with a valid attestation", async () => {
  const res = await payFetch(url());
  assert.equal(res.status, 200);
  assert.deepEqual(
    calls.map((c) => c.kind),
    ["verify", "settle"],
  );
  const settle = calls[1]!;
  assert.equal(getAddress(settle.from!), buyer.address);
  assert.equal(getAddress(settle.to!), seller.address);
  assert.equal(settle.value, "1000");

  const receipt = decodePaymentResponseHeader(res.headers.get("payment-response")!);
  assert.equal(receipt.success, true);

  const body = (await res.json()) as SignedAttestationJSON;
  const att = attestationFromJSON(body.attestation);
  assert.equal(att.buyer, buyer.address);
  assert.equal(att.seller, seller.address);
  const ok = await verifyTypedData({
    ...attestationTypedData(market, att, CHAIN_ID),
    address: seller.address,
    signature: body.signature as Hex,
  });
  assert.equal(ok, true);
});

test("failed settlement returns no attestation", async () => {
  settleOk = false;
  const res = await payFetch(url());
  assert.notEqual(res.status, 200);
  const text = await res.text();
  assert.equal(text.includes("signature"), false, "attestation must not leak when settlement fails");
});

test("buyer param must be the payer; mismatch is refused without settling", async () => {
  const other = privateKeyToAccount(generatePrivateKey()).address;
  const res = await payFetch(url(other));
  assert.equal(res.status, 403);
  assert.deepEqual(
    calls.map((c) => c.kind),
    ["verify"],
  );
});

test("bad input is rejected before any payment is asked", async () => {
  const res = await fetch(`${base}/price?productKey=0x${"11".repeat(32)}&buyer=${buyer.address}`);
  assert.equal(res.status, 404);
  assert.equal(res.headers.get("payment-required"), null);
});
