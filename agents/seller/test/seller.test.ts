import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { verifyTypedData, type Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { CHAIN_ID, attestationFromJSON, attestationTypedData, type SignedAttestationJSON } from "@fiyatmuhur/shared";
import { createApp } from "../src/app";
import { loadCatalog } from "../src/catalog";

const market = "0x00000000000000000000000000000000000f1a70" as const;
const buyer = "0x00000000000000000000000000000000000000bb" as const;
const account = privateKeyToAccount(generatePrivateKey());
const catalog = loadCatalog();
const [first] = [...catalog.values()];
let base = "";
let close: () => void;

before(async () => {
  const app = createApp({ account, market, chainId: CHAIN_ID, catalog, quote: (e) => e.priceKurus });
  const server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  close = () => server.close();
});
after(() => close());

test("GET /price returns a signed attestation that verifies", async () => {
  const res = await fetch(`${base}/price?productKey=${first!.productKey}&buyer=${buyer}`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as SignedAttestationJSON;
  const att = attestationFromJSON(body.attestation);

  assert.equal(att.productKey, first!.productKey);
  assert.equal(att.price, first!.priceKurus);
  assert.equal(att.seller, account.address);
  assert.equal(att.buyer.toLowerCase(), buyer.toLowerCase());
  const now = BigInt(Math.floor(Date.now() / 1000));
  assert.ok(att.timestamp <= now && att.timestamp > now - 10n);

  const ok = await verifyTypedData({
    ...attestationTypedData(market, att, CHAIN_ID),
    address: account.address,
    signature: body.signature as Hex,
  });
  assert.equal(ok, true);
});

test("each answer gets a fresh nonce", async () => {
  const url = `${base}/price?productKey=${first!.productKey}&buyer=${buyer}`;
  const [a, b] = await Promise.all([fetch(url).then((r) => r.json()), fetch(url).then((r) => r.json())]);
  assert.notEqual((a as SignedAttestationJSON).attestation.nonce, (b as SignedAttestationJSON).attestation.nonce);
});

test("accepts a lowercase buyer address", async () => {
  const lower = account.address.toLowerCase();
  const res = await fetch(`${base}/price?productKey=${first!.productKey}&buyer=${lower}`);
  assert.equal(res.status, 200);
  const body = (await res.json()) as SignedAttestationJSON;
  assert.equal(body.attestation.buyer, account.address);
});

test("rejects bad input", async () => {
  const unknown = `0x${"11".repeat(32)}`;
  assert.equal((await fetch(`${base}/price?productKey=${unknown}&buyer=${buyer}`)).status, 404);
  assert.equal((await fetch(`${base}/price?productKey=0x1234&buyer=${buyer}`)).status, 400);
  assert.equal((await fetch(`${base}/price?productKey=${first!.productKey}&buyer=nope`)).status, 400);
});

test("GET /products lists the catalog without prices", async () => {
  const list = (await (await fetch(`${base}/products`)).json()) as Record<string, unknown>[];
  assert.equal(list.length, catalog.size);
  assert.equal("priceKurus" in list[0]!, false);
});
