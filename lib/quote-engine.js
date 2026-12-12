import { USDC_MINT, SOL_MINT } from "./tokens.js";

/**
 * Convert a merchant's local fiat price into exact USDC settlement amount.
 */
export function convertFiatToUsdc(amountFiat, fiatPerUsdc) {
  const amt = Number(amountFiat);
  const rate = Number(fiatPerUsdc);
  if (!Number.isFinite(amt) || amt <= 0) throw new Error("Amount must be positive.");
  if (!Number.isFinite(rate) || rate <= 0) throw new Error("Invalid currency rate.");
  return Number((amt / rate).toFixed(6));
}

/**
 * Constant-product price impact estimate (%) for swapping orderUsd against a pool with reserveUsd.
 */
export function estimateSwapImpactPct(orderUsd, reserveUsd) {
  const order = Math.max(0, Number(orderUsd) || 0);
  const reserve = Math.max(0, Number(reserveUsd) || 0);
  if (order === 0) return 0;
  if (reserve <= 0) return 100;
  const half = reserve / 2;
  return Number(((order / (half + order)) * 100).toFixed(3));
}

/**
 * Evaluate whether an everyday shopper can safely pay a merchant bill using a given Solana token.
 * The direct transfer amount uses the spot quote. A swap estimate is shown separately.
 */
export function evaluatePaymentQuote({
  symbol,
  mint,
  tokenPriceUsd,
  decimals = 6,
  fiatAmount,
  currencyCode,
  fiatPerUsdc,
  usdcUsdPrice = 1,
  bestPoolReserveUsd = 0,
  bestPoolVol24h = 0,
  bestPoolDex = "",
  gtScore = null,
  priceChange24h = null,
}) {
  const isDirectUsdc = mint === USDC_MINT;
  const usdcAmount = convertFiatToUsdc(fiatAmount, fiatPerUsdc);
  const usdEquivalent = usdcAmount * usdcUsdPrice;
  const precision = Number.isInteger(decimals) && decimals >= 0 ? Math.min(decimals, 9) : 6;
  const tokenAmount = isDirectUsdc ? usdcAmount : Number((usdEquivalent / tokenPriceUsd).toFixed(precision));

  if (!(tokenPriceUsd > 0 && Number.isFinite(tokenPriceUsd)) || !(tokenAmount > 0 && Number.isFinite(tokenAmount))) {
    return {
      status: "BLOCKED",
      badge: "Unavailable",
      headline: tokenPriceUsd > 0 ? "The amount is too small to quote." : `No live market price for ${symbol || "this token"}.`,
      explanation: "Without a live market price on Solana DEXs, PayAnySol cannot guarantee the merchant gets paid accurately. Please pick SOL or USDC instead.",
      isDirectUsdc,
      usdcAmount,
      usdEquivalent,
      tokenAmount: null,
      impactPct: 100,
      bufferPct: 0,
      estimatedExtraCostUsd: 0,
    };
  }

  const impactPct = isDirectUsdc ? 0 : estimateSwapImpactPct(usdEquivalent, bestPoolReserveUsd);
  // Swap costs are illustrative. A direct transfer must never charge an assumed swap fee.
  const swapFeePct = isDirectUsdc ? 0 : 0.25;
  const totalCostPct = isDirectUsdc ? 0 : Number((impactPct + swapFeePct).toFixed(3));
  const effectiveUsdNeeded = usdEquivalent * (1 + totalCostPct / 100);
  const estimatedExtraCostUsd = isDirectUsdc ? 0 : Number((effectiveUsdNeeded - usdEquivalent).toFixed(4));

  let status = "READY";
  let badge = "Ready to pay";
  let headline = isDirectUsdc
    ? "Direct USDC payment — zero swap fee."
    : `Deep liquidity for this ${symbol} payment.`;
  let explanation = isDirectUsdc
    ? `Your wallet sends ${usdcAmount} USDC straight to the merchant with no conversion cost.`
    : `${symbol} has deep liquidity on ${bestPoolDex || "Solana DEXs"} ($${formatCompact(bestPoolReserveUsd)} pool). Estimated conversion impact is only ${impactPct.toFixed(2)}% (~$${estimatedExtraCostUsd.toFixed(2)}).`;

  const lowGt = gtScore !== null && Number.isFinite(gtScore) && gtScore < 45;

  if (!isDirectUsdc) {
    if (bestPoolReserveUsd < 10_000 || impactPct >= 5 || lowGt) {
      status = "BLOCKED";
      badge = "Not recommended";
      if (lowGt) {
        headline = `Low token safety score (${Math.round(gtScore)}/100) for ${symbol}.`;
        explanation = `CoinGecko's security check flagged ${symbol} as higher risk (GT Score ${Math.round(gtScore)}/100). To protect you and the merchant, please switch to SOL or USDC.`;
      } else {
        headline = `Not enough liquidity to swap ${symbol} safely.`;
        explanation = `The largest Solana pool for ${symbol} only holds $${formatCompact(bestPoolReserveUsd)}, which would lose ~${impactPct.toFixed(1)}% on this payment. Switch to SOL or USDC for a fair rate.`;
      }
    } else if (bestPoolReserveUsd < 100_000 || impactPct >= 1.0 || (gtScore !== null && gtScore < 60)) {
      status = "CAUTION";
      badge = "Small pool — higher cost";
      headline = `You can pay with ${symbol}, but conversion costs ~${totalCostPct.toFixed(2)}%.`;
      explanation = `Pool liquidity is modest ($${formatCompact(bestPoolReserveUsd)} on ${bestPoolDex || "Solana"}), adding about $${estimatedExtraCostUsd.toFixed(2)} in swap cost. Paying with SOL or USDC would be cheaper.`;
    }
  }

  return {
    status,
    badge,
    headline,
    explanation,
    isDirectUsdc,
    fiatAmount: Number(fiatAmount),
    currencyCode: String(currencyCode || "usd").toLowerCase(),
    fiatPerUsdc: Number(fiatPerUsdc),
    usdcAmount,
    usdcExact: usdcAmount,
    usdEquivalent,
    tokenPriceUsd: Number(tokenPriceUsd),
    tokenAmount,
    impactPct,
    swapFeePct,
    totalCostPct,
    estimatedExtraCostUsd,
    bestPoolReserveUsd: Number(bestPoolReserveUsd || 0),
    bestPoolVol24h: Number(bestPoolVol24h || 0),
    bestPoolDex: bestPoolDex || (isDirectUsdc ? "Direct SPL Transfer" : "Solana DEX"),
    gtScore,
    priceChange24h,
  };
}

/**
 * Build an official Solana Pay Transfer Request URI (scannable by Phantom / Solflare).
 */
export function buildSolanaPayUri({ merchant, amount, mint, label, message, memo }) {
  if (!merchant || !Number.isFinite(Number(amount)) || Number(amount) <= 0) return "";
  const params = new URLSearchParams();
  const units = Number(amount).toLocaleString("en-US", { maximumFractionDigits: 9, useGrouping: false });
  if (Number(units) <= 0) return "";
  params.set("amount", units);
  // Native SOL omits spl-token; SPL tokens include spl-token=<mint>
  if (mint && mint !== SOL_MINT) {
    params.set("spl-token", mint);
  }
  if (label) params.set("label", label);
  if (message) params.set("message", message);
  if (memo) params.set("memo", memo);
  return `solana:${merchant}?${params.toString()}`;
}

export function buildJupiterSwapUrl(inputMint) {
  if (!inputMint || inputMint === USDC_MINT) {
    return `https://jup.ag/swap/SOL-${USDC_MINT}`;
  }
  return `https://jup.ag/swap/${inputMint}-${USDC_MINT}`;
}

function formatCompact(n) {
  const v = Number(n) || 0;
  if (v >= 1e9) return `${(v / 1e9).toFixed(2)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return v.toFixed(0);
}
