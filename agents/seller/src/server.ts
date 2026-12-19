import { createApp } from "./app";
import { loadCatalog } from "./catalog";
import { loadConfig } from "./config";

const cfg = loadConfig();
const catalog = loadCatalog();

const app = createApp({
  account: cfg.account,
  market: cfg.market,
  chainId: cfg.chainId,
  catalog,
  quote: (entry) => entry.priceKurus,
  info: { index: cfg.index },
});

app.listen(cfg.port, "127.0.0.1", () => {
  console.log(
    `seller ${cfg.index} ${cfg.account.address} on http://127.0.0.1:${cfg.port}` +
      ` | ${catalog.size} products | market ${cfg.market ?? "NOT DEPLOYED"}`,
  );
});
