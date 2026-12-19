import type { Address, Hex } from "viem";

/**
 * A price signed by a seller ("seal"). Mirrors `PriceMarket.Attestation` in Solidity.
 * Field order matters: it defines the EIP-712 type (see eip712.ts).
 */
export type Attestation = {
  /** keccak256 of "site:productCode:variant" (see productKey.ts). */
  productKey: Hex;
  /** Price in kuruş (1 TL = 100 kuruş). */
  price: bigint;
  /** Unix seconds (uint64). */
  timestamp: bigint;
  /** Signer. */
  seller: Address;
  /** The requesting buyer; only this address can submit the attestation. */
  buyer: Address;
  /** Unique per seller; replay protection. */
  nonce: bigint;
};

export type SignedAttestation = {
  attestation: Attestation;
  signature: Hex;
};

/** JSON-safe form for HTTP: bigints as decimal strings. */
export type AttestationJSON = {
  productKey: Hex;
  price: string;
  timestamp: string;
  seller: Address;
  buyer: Address;
  nonce: string;
};

export type SignedAttestationJSON = {
  attestation: AttestationJSON;
  signature: Hex;
};

/** Contents of shared/deployments.json, written by the deploy step. */
export type Deployments = {
  chainId: number;
  priceMarket: Address;
  stakeToken: Address;
  /** Block the contract was deployed in; the dashboard reads events from here. */
  deployBlock: number;
};

export function attestationToJSON(a: Attestation): AttestationJSON {
  return {
    productKey: a.productKey,
    price: a.price.toString(),
    timestamp: a.timestamp.toString(),
    seller: a.seller,
    buyer: a.buyer,
    nonce: a.nonce.toString(),
  };
}

export function attestationFromJSON(j: AttestationJSON): Attestation {
  return {
    productKey: j.productKey,
    price: BigInt(j.price),
    timestamp: BigInt(j.timestamp),
    seller: j.seller,
    buyer: j.buyer,
    nonce: BigInt(j.nonce),
  };
}
