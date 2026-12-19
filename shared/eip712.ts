import type { Address } from "viem";
import { CHAIN_ID } from "./constants";
import type { Attestation } from "./types";

export const EIP712_NAME = "FiyatMuhur";
export const EIP712_VERSION = "1";

/** Must equal the type string hashed in PriceMarket.sol (ATTESTATION_TYPEHASH). */
export const ATTESTATION_TYPE =
  "Attestation(bytes32 productKey,uint256 price,uint64 timestamp,address seller,address buyer,uint256 nonce)";

export const attestationTypes = {
  Attestation: [
    { name: "productKey", type: "bytes32" },
    { name: "price", type: "uint256" },
    { name: "timestamp", type: "uint64" },
    { name: "seller", type: "address" },
    { name: "buyer", type: "address" },
    { name: "nonce", type: "uint256" },
  ],
} as const;

export function buildDomain(verifyingContract: Address, chainId: number = CHAIN_ID) {
  return {
    name: EIP712_NAME,
    version: EIP712_VERSION,
    chainId,
    verifyingContract,
  } as const;
}

/**
 * Everything viem needs to sign or verify an attestation:
 * `account.signTypedData(attestationTypedData(...))` on the seller side,
 * `verifyTypedData({ ...attestationTypedData(...), address, signature })` on the buyer side.
 */
export function attestationTypedData(
  verifyingContract: Address,
  attestation: Attestation,
  chainId: number = CHAIN_ID,
) {
  return {
    domain: buildDomain(verifyingContract, chainId),
    types: attestationTypes,
    primaryType: "Attestation",
    message: attestation,
  } as const;
}
