import assert from "node:assert/strict";
import handle from "../api/actions-pay.js";
import quote from "../api/quote.js";
import { evaluatePaymentQuote, buildSolanaPayUri } from "../lib/quote-engine.js";
import { CURATED_TOKENS, SOL_MINT, USDC_MINT } from "../lib/tokens.js";

process.env.COINGECKO_PRO_API_KEY = "offline-fixture";
const jup = CURATED_TOKENS.find(t => t.symbol === "JUP").mint;
globalThis.fetch = async (url, opts) => {
  assert.equal(opts.headers["x-cg-pro-api-key"], "offline-fixture");
  assert.ok(!url.includes("offline-fixture"));
  if (url.includes("/simple/price?")) {
    return Response.json({ "usd-coin": { usd: 1, krw: 1300 }, solana: { krw: 78000 } });
  }
  return Response.json({ data: [] });
};
async function request(handler, url, method="GET") {
  const res = { statusCode: 200, headers: {}, setHeader(k,v) { this.headers[k] = v; },
    end(body) { assert.ok(!body?.includes("offline-fixture")); this.data = body && JSON.parse(body); } };
  await handler({ url, method, headers: { host: "untrusted.invalid" } }, res);
  return res;
}
const path = "/api/actions/pay?amount=12500&currency=krw&item=Coffee+%26+cake&mint=" + jup;
const preflight = await request(handle, path, "OPTIONS");
assert.equal(preflight.statusCode, 204);
assert.equal(preflight.headers["Access-Control-Allow-Origin"], "*");
const actions = (await request(handle, path)).data.links.actions;
assert.equal(actions.length, 3);
for (const [i, action] of actions.entries()) {
  assert.equal(action.type, "external-link");
  const { data } = await request(handle, action.href, "POST");
  const target = new URL(data.externalLink);
  assert.equal(data.type, "external-link");
  assert.equal(target.origin, "https://payanysol.vercel.app");
  assert.equal(target.searchParams.get("item"), "Coffee & cake");
  assert.equal(target.searchParams.get("mint"), [USDC_MINT, SOL_MINT, jup][i]);
}
for (const q of ["amount=NaN", "amount=-1", "mint=bad", "merchant=123", "currency=foo"]) {
  assert.equal((await request(quote, "/api/quote?" + q)).statusCode, 400);
  assert.equal((await request(handle, "/api/actions/pay?" + q)).statusCode, 400);
}
assert.equal((await request(quote, "/api/quote?currency=gbp")).statusCode, 503);
const blocked = (await request(quote, "/api/quote?mint=" + jup)).data;
assert.equal(blocked.quote.status, "BLOCKED");
assert.equal(blocked.payment.solanaPayUri, null);
assert.equal(blocked.payment.jupiterSwapUrl, null);
assert.ok(blocked.payment.solanaPayUsdcUri.includes(USDC_MINT));
const tiny = (await request(quote, "/api/quote?amount=1&currency=krw&mint=" + USDC_MINT)).data;
assert.equal(tiny.quote.tokenAmount, 0.000769);
const direct = evaluatePaymentQuote({ symbol:"SOL", mint:SOL_MINT, tokenPriceUsd:100,
  fiatAmount:10, fiatPerUsdc:1, bestPoolReserveUsd:5000000, decimals:9 });
assert.equal(direct.tokenAmount, .1);
assert.ok(direct.totalCostPct > 0);
assert.match(buildSolanaPayUri({merchant:"wallet", amount:1e-9, mint:SOL_MINT}), /amount=0\.000000001$/);
assert.equal(buildSolanaPayUri({merchant:"wallet", amount:0, mint:SOL_MINT}), "");
console.log("Checkout precision, rate failure, action recovery and blocked-token cases passed.");
