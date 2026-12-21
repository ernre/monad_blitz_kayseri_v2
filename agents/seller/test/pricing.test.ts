import assert from "node:assert/strict";
import { test } from "node:test";
import { THRESHOLD_BPS } from "@fiyatmuhur/shared";
import { HONEST_JITTER_BPS, honestPrice, liePrice } from "../src/pricing";

const ref = 6_499_900n;
const bps = (p: bigint) => Number(((p - ref) * 10_000n) / ref);

test("honest quotes stay within the jitter band", () => {
  for (let i = 0; i < 2000; i++) {
    const d = bps(honestPrice(ref));
    assert.ok(d >= -HONEST_JITTER_BPS && d <= HONEST_JITTER_BPS, `deviation ${d} bps`);
  }
  assert.equal(honestPrice(ref, () => 0), (ref * 9_950n) / 10_000n);
  assert.equal(honestPrice(ref, () => 0.999999), (ref * 10_050n) / 10_000n);
});

test("lying quotes are 15-25% high, far above the slash threshold", () => {
  for (let i = 0; i < 2000; i++) {
    const d = bps(liePrice(ref));
    assert.ok(d >= 1500 && d <= 2500, `deviation ${d} bps`);
    assert.ok(d > THRESHOLD_BPS);
  }
});
