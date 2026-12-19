import { keccak256, stringToBytes, type Hex } from "viem";

/**
 * productKey = keccak256(abi.encodePacked("site:productCode:variant")).
 * Sellers and buyers must build it the same way, so it lives here.
 */
export function productKey(site: string, productCode: string, variant = ""): Hex {
  return keccak256(stringToBytes(`${site}:${productCode}:${variant}`));
}
