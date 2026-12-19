import assert from "node:assert/strict";
import { test } from "node:test";
import { encodePacked, keccak256, verifyTypedData } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import {
  ATTESTATION_TYPE,
  CHAIN_ID,
  attestationFromJSON,
  attestationToJSON,
  attestationTypedData,
  attestationTypes,
  monadTestnet,
  productKey,
  type Attestation,
} from "./index";

const market = "0x00000000000000000000000000000000000000aa" as const;

function sampleAttestation(seller: `0x${string}`): Attestation {
  return {
    productKey: productKey("trendyol", "p-123456", "128gb-siyah"),
    price: 4_999_900n,
    timestamp: 1_797_600_000n,
    seller,
    buyer: "0x00000000000000000000000000000000000000bb",
    nonce: 1n,
  };
}

test("seller signature verifies against the attestation", async () => {
  const seller = privateKeyToAccount(generatePrivateKey());
  const att = sampleAttestation(seller.address);
  const signature = await seller.signTypedData(attestationTypedData(market, att));
  const ok = await verifyTypedData({ ...attestationTypedData(market, att), address: seller.address, signature });
  assert.equal(ok, true);
});

test("a changed price no longer verifies", async () => {
  const seller = privateKeyToAccount(generatePrivateKey());
  const att = sampleAttestation(seller.address);
  const signature = await seller.signTypedData(attestationTypedData(market, att));
  const tampered = { ...att, price: att.price + 1n };
  const ok = await verifyTypedData({ ...attestationTypedData(market, tampered), address: seller.address, signature });
  assert.equal(ok, false);
});

test("type string matches the types object", () => {
  const fields = attestationTypes.Attestation.map((f) => `${f.type} ${f.name}`).join(",");
  assert.equal(ATTESTATION_TYPE, `Attestation(${fields})`);
});

test("productKey equals keccak256(abi.encodePacked(string))", () => {
  const expected = keccak256(encodePacked(["string"], ["hepsiburada:HBC0001:"]));
  assert.equal(productKey("hepsiburada", "HBC0001"), expected);
});

test("JSON round trip keeps bigints", () => {
  const att = sampleAttestation("0x00000000000000000000000000000000000000cc");
  const json = JSON.parse(JSON.stringify(attestationToJSON(att)));
  assert.deepEqual(attestationFromJSON(json), att);
});

test("viem's monadTestnet matches our chain id", () => {
  assert.equal(monadTestnet.id, CHAIN_ID);
});
