// The buyer's x402 path against a real seller app (x402 middleware) and a fake facilitator:
// no chain and no funds needed. Covers payment, settlement receipt and off-chain verification.
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { getAddress } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { FacilitatorClient } from "@x402/core/server";
import { CHAIN_ID, X402_NETWORK } from "@fiyatmuhur/shared";
// Test-only reach into the seller package: the real server the buyer talks to.
import { createApp } from "../../seller/src/app";
import { loadCatalog } from "../../seller/src/catalog";
import { createPaywall, payerOf } from "../../seller/src/paywall";
import { createPayingFetch } from "../src/pay";
import { queryAll } from "../src/query";

const market = "0x00000000000000000000000000000000000f1a70" as const;
const seller = privateKeyToAccount(generatePrivateKey());
const buyer = privateKeyToAccount(generatePrivateKey());
const catalog = loadCatalog();
const [first] = [...catalog.values()];
const settled: { from: string; to: string; value: string }[] = [];
const TX = `0x${"cd".repeat(32)}`;

const facilitator = {
  async getSupported() {
    return { kinds: [{ x402Version: 2, scheme: "exact", network: X402_NETWORK }], extensions: [], signers: {} };
  },
  async verify(p: { payload: Record<string, unknown> }) {
    return { isValid: true, payer: (p.payload as { authorization: { from: string } }).authorization.from };
  },
  async settle(p: { payload: Record<string, unknown> }) {
    const a = (p.payload as { authorization: { from: string; to: string; value: string } }).authorization;
    settled.push(a);
    return { success: true, transaction: TX, network: X402_NETWORK, payer: a.from, amount: a.value };
  },
} as unknown as FacilitatorClient;

let url = "";
let close: () => void;
before(async () => {
  const app = createApp({
    account: seller,
    market,
    chainId: CHAIN_ID,
    catalog,
    quote: (e) => e.priceKurus,
    paywall: createPaywall({ payTo: seller.address, facilitator }),
    payer: payerOf,
  });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
after(() => close());

test("buyer pays the seller over x402 and gets a verified attestation plus the settlement tx", async () => {
  const pay = createPayingFetch(buyer, true);
  const [q] = await queryAll({ urls: [url], productKey: first!.productKey, buyer: buyer.address, market, pay });
  assert.ok(q!.ok, q!.ok ? "" : q!.error);
  assert.equal(q!.paymentTx, TX);
  assert.equal(settled.length, 1);
  assert.equal(getAddress(settled[0]!.from), buyer.address);
  assert.equal(getAddress(settled[0]!.to), seller.address);
  assert.equal(settled[0]!.value, "1000");
});

test("without payment the paywalled seller is reported as a failed quote, not a crash", async () => {
  const pay = createPayingFetch(buyer, false);
  const [q] = await queryAll({ urls: [url], productKey: first!.productKey, buyer: buyer.address, market, pay });
  assert.equal(q!.ok, false);
  assert.match(q!.ok ? "" : q!.error, /HTTP 402/);
});

test("an attestation signed for another verifying contract is rejected off-chain", async () => {
  const pay = createPayingFetch(buyer, true);
  const other = "0x00000000000000000000000000000000000000aa" as const;
  const [q] = await queryAll({ urls: [url], productKey: first!.productKey, buyer: buyer.address, market: other, pay });
  assert.equal(q!.ok, false);
  assert.match(q!.ok ? "" : q!.error, /signature/);
});
