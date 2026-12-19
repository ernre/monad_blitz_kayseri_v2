import { createApp } from "./app";
import { loadCatalog } from "./catalog";
import { loadConfig } from "./config";
import { createPaywall, payerOf } from "./paywall";
import { makeQuote } from "./pricing";

const cfg = loadConfig();
const catalog = loadCatalog();

// NO_PAYMENT=true skips x402 (cut plan, AGENTS.md section 8). Signatures and slashing are unaffected.
const paid = process.env.NO_PAYMENT !== "true";

const app = createApp({
  account: cfg.account,
  market: cfg.market,
  chainId: cfg.chainId,
  catalog,
  quote: makeQuote(cfg.lie),
  // Deliberately not exposing `lie`: buyers must find the liar through the contract.
  info: { index: cfg.index, x402: paid },
  ...(paid ? { paywall: createPaywall({ payTo: cfg.account.address }), payer: payerOf } : {}),
});

app.listen(cfg.port, "127.0.0.1", () => {
  console.log(
    `seller ${cfg.index} ${cfg.account.address} on http://127.0.0.1:${cfg.port}` +
      ` | ${cfg.lie ? "LYING (+15-25%)" : "honest"} | ${paid ? "x402 $0.001/query" : "NO PAYMENT"}` +
      ` | ${catalog.size} products | market ${cfg.market ?? "NOT DEPLOYED"}`,
  );
});

// Started by start-all.ts: exit when the launcher goes away so no orphan keeps the port.
if (process.env.EXIT_WITH_PARENT === "1") {
  process.stdin.on("close", () => process.exit(0));
  process.stdin.resume();
}
process.on("SIGTERM", () => process.exit(0));
process.on("SIGINT", () => process.exit(0));
