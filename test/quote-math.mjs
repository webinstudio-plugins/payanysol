import assert from "node:assert/strict";
import {
  convertFiatToUsdc,
  estimateSwapImpactPct,
  evaluatePaymentQuote,
  buildSolanaPayUri,
} from "../lib/quote-engine.js";
import { USDC_MINT, SOL_MINT } from "../lib/tokens.js";

// 1. KRW -> USDC conversion
const usdc = convertFiatToUsdc(13154, 1315.4);
assert.equal(usdc, 10);

// 2. Swap price impact math
const impSmall = estimateSwapImpactPct(10, 20_000_000);
assert.ok(impSmall < 0.01, `expected tiny impact, got ${impSmall}`);
const impThin = estimateSwapImpactPct(500, 10_000);
assert.ok(impThin > 8 && impThin < 10, `expected ~9.09%, got ${impThin}`);

// 3. Direct USDC verdict
const qUsdc = evaluatePaymentQuote({
  symbol: "USDC",
  mint: USDC_MINT,
  tokenPriceUsd: 1,
  fiatAmount: 12500,
  currencyCode: "krw",
  fiatPerUsdc: 1315.4,
});
assert.equal(qUsdc.status, "READY");
assert.equal(qUsdc.impactPct, 0);
assert.equal(qUsdc.totalCostPct, 0);

// 4. Deep SOL pool verdict
const qSol = evaluatePaymentQuote({
  symbol: "SOL",
  mint: SOL_MINT,
  tokenPriceUsd: 68.5,
  fiatAmount: 12500,
  currencyCode: "krw",
  fiatPerUsdc: 1315.4,
  bestPoolReserveUsd: 18_000_000,
  bestPoolDex: "Raydium CLMM",
  gtScore: 95,
});
assert.equal(qSol.status, "READY");
assert.ok(qSol.tokenAmount > 0.13 && qSol.tokenAmount < 0.15);

// 5. Blocked illiquid/risky token verdict
const qBlocked = evaluatePaymentQuote({
  symbol: "SCAMX",
  mint: "FakeMint11111111111111111111111111111111111",
  tokenPriceUsd: 0.01,
  fiatAmount: 50000,
  currencyCode: "krw",
  fiatPerUsdc: 1315.4,
  bestPoolReserveUsd: 1500,
  gtScore: 22,
});
assert.equal(qBlocked.status, "BLOCKED");

// 6. Official Solana Pay URI format
const uriSol = buildSolanaPayUri({
  merchant: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
  amount: 0.14,
  mint: SOL_MINT,
  label: "Seoul Roasters",
});
assert.ok(uriSol.startsWith("solana:vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg?"));
assert.ok(!uriSol.includes("spl-token="), "Native SOL URI must not include spl-token");

const uriUsdc = buildSolanaPayUri({
  merchant: "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg",
  amount: 9.5,
  mint: USDC_MINT,
  label: "Seoul Roasters",
});
assert.ok(uriUsdc.includes(`spl-token=${USDC_MINT}`), "SPL token URI must include spl-token");

console.log("ALL PAYANYSOL UNIT TESTS PASSED:", {
  usdc,
  impSmall,
  impThin,
  qSolTokenAmt: qSol.tokenAmount,
  qBlockedStatus: qBlocked.status,
});
