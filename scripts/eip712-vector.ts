// Prints a signed attestation made with viem and shared/eip712.ts, for the Solidity cross-check
// test (contracts/test/PriceMarket.t.sol: test_viemSignatureVerifiesOnChain).
// Re-run and update the test constants whenever the Attestation type or EIP-712 domain changes:
//
//   pnpm tsx scripts/eip712-vector.ts

import { privateKeyToAccount } from "viem/accounts";
import { CHAIN_ID, attestationTypedData, productKey, type Attestation } from "@fiyatmuhur/shared";

// Anvil's well-known default key #0. Public test key: never fund it on a real network.
const TEST_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
// Address the test places PriceMarket at (deployCodeTo): address(uint160(0xf1a70)).
const MARKET = "0x00000000000000000000000000000000000f1a70";

const seller = privateKeyToAccount(TEST_KEY);
const attestation: Attestation = {
  productKey: productKey("trendyol", "p-123456", "128gb-siyah"),
  price: 4_999_900n,
  timestamp: 1_797_600_000n,
  seller: seller.address,
  buyer: "0x00000000000000000000000000000000000000bb",
  nonce: 42n,
};

const signature = await seller.signTypedData(attestationTypedData(MARKET, attestation, CHAIN_ID));

console.log(
  JSON.stringify(
    { chainId: CHAIN_ID, market: MARKET, ...attestation, price: `${attestation.price}`, timestamp: `${attestation.timestamp}`, nonce: `${attestation.nonce}`, signature },
    null,
    2,
  ),
);
