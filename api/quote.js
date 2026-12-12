import { cgFetch } from "../lib/coingecko.js";
import { TOKEN_BY_MINT, USDC_MINT } from "../lib/tokens.js";
import { checkoutFields, checkoutOrigin, fail } from "../lib/checkout.js";
import {
  evaluatePaymentQuote,
  buildSolanaPayUri,
  buildJupiterSwapUrl,
} from "../lib/quote-engine.js";

export default async function handler(req, res) {
  try {
    const fields = checkoutFields(req);
    if (!fields) return fail(res, 400, "Check the amount, currency and Solana addresses.");
    const { amount, currency, mint, merchant, label, message, fiatInfo } = fields;
    const knownToken = TOKEN_BY_MINT[mint] || null;
    const isDirectUsdc = mint === USDC_MINT;

    const provenance = [];

    // 1. Live FX rate for currency via CoinGecko Pro /simple/price
    const fxRes = await cgFetch(
      `/simple/price?ids=usd-coin&vs_currencies=usd,${fiatInfo.code}&include_24hr_change=true`,
      30_000
    );
    provenance.push({ endpoint: fxRes.endpoint, cached: fxRes.cached, fetchedAt: fxRes.fetchedAt });
    const usdcData = fxRes.data?.["usd-coin"] || {};
    const fiatPerUsdc = Number(usdcData[currency]);
    const usdcUsdPrice = Number(usdcData.usd);
    if (![fiatPerUsdc, usdcUsdPrice].every(n => Number.isFinite(n) && n > 0)) {
      return fail(res, 503, "A live exchange rate is required. Please retry.");
    }

    // 2. Token price + liquidity pools + security info (live CoinGecko Pro onchain endpoints)
    const [priceRes, poolsRes, infoRes] = await Promise.all([
      cgFetch(`/onchain/simple/networks/solana/token_price/${encodeURIComponent(mint)}?include_24hr_price_change=true`, 25_000).catch(() => null),
      isDirectUsdc
        ? Promise.resolve(null)
        : cgFetch(`/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/pools?include=dex&page=1`, 45_000).catch(() => null),
      cgFetch(`/onchain/networks/solana/tokens/${encodeURIComponent(mint)}/info`, 120_000).catch(() => null),
    ]);

    if (priceRes) provenance.push({ endpoint: priceRes.endpoint, cached: priceRes.cached, fetchedAt: priceRes.fetchedAt });
    if (poolsRes) provenance.push({ endpoint: poolsRes.endpoint, cached: poolsRes.cached, fetchedAt: poolsRes.fetchedAt });
    if (infoRes) provenance.push({ endpoint: infoRes.endpoint, cached: infoRes.cached, fetchedAt: infoRes.fetchedAt });

    const priceAttrs = priceRes?.data?.data?.attributes || {};
    let tokenPriceUsd = Number(priceAttrs.token_prices?.[mint] || 0);
    const changeRaw = priceAttrs.h24_price_change_percentage?.[mint];
    const priceChange24h = changeRaw !== undefined && changeRaw !== null ? Number(Number(changeRaw).toFixed(2)) : null;

    if (isDirectUsdc && (!tokenPriceUsd || tokenPriceUsd <= 0)) {
      tokenPriceUsd = usdcUsdPrice;
    }

    // Parse token metadata & GT security score
    const infoAttrs = infoRes?.data?.data?.attributes || {};
    const symbol = knownToken?.symbol || String(infoAttrs.symbol || `${mint.slice(0, 4)}…${mint.slice(-4)}`).slice(0, 24);
    const tokenName = knownToken?.name || infoAttrs.name || symbol;
    const tokenImage = infoAttrs.image_url || null;
    const gtScore = infoAttrs.gt_score !== undefined && infoAttrs.gt_score !== null ? Number(Number(infoAttrs.gt_score).toFixed(1)) : null;

    // Parse best liquidity pool on Solana for swap safety check
    const dexMap = new Map();
    for (const inc of poolsRes?.data?.included || []) {
      if (inc.type === "dex") dexMap.set(inc.id, inc.attributes?.name || inc.id);
    }

    const rawPools = poolsRes?.data?.data || [];
    const pools = rawPools
      .map((p) => {
        const a = p.attributes || {};
        const dexId = p.relationships?.dex?.data?.id || "";
        return {
          address: a.address || "",
          name: a.name || "",
          dex: dexMap.get(dexId) || dexId || "Solana DEX",
          reserveUsd: Number(a.reserve_in_usd || 0),
          vol24h: Number(a.volume_usd?.h24 || 0),
          basePriceUsd: p.relationships?.base_token?.data?.id === "solana_" + mint ? Number(a.base_token_price_usd || 0) : 0,
        };
      })
      .sort((a, b) => b.reserveUsd - a.reserveUsd);

    const bestPool = pools[0] || null;
    if ((!tokenPriceUsd || tokenPriceUsd <= 0) && bestPool?.basePriceUsd > 0) {
      tokenPriceUsd = bestPool.basePriceUsd;
    }

    const quote = evaluatePaymentQuote({
      symbol,
      mint,
      tokenPriceUsd,
      decimals: knownToken?.decimals ?? infoAttrs.decimals,
      fiatAmount: amount,
      currencyCode: fiatInfo.code,
      fiatPerUsdc,
      usdcUsdPrice,
      bestPoolReserveUsd: bestPool?.reserveUsd || 0,
      bestPoolVol24h: bestPool?.vol24h || 0,
      bestPoolDex: bestPool?.dex || "",
      gtScore,
      priceChange24h,
    });

    // Build official Solana Pay URI:
    // - Direct USDC or native SOL transfer request URI scannable by Phantom/Solflare
    const solanaPayDirectUsdcUri = buildSolanaPayUri({
      merchant,
      amount: quote.usdcAmount,
      mint: USDC_MINT,
      label,
      message: `${message} (${fiatInfo.symbol}${amount} ${fiatInfo.code.toUpperCase()} -> ${quote.usdcAmount} USDC)`,
      memo: `PayAnySol:${fiatInfo.code.toUpperCase()}:${amount}`,
    });

    const solanaPaySelectedTokenUri = quote.status !== "BLOCKED" && quote.tokenAmount
      ? buildSolanaPayUri({
          merchant,
          amount: quote.tokenAmount,
          mint,
          label,
          message: `${message} (${fiatInfo.symbol}${amount} ${fiatInfo.code.toUpperCase()} in ${symbol})`,
          memo: `PayAnySol:${symbol}:${fiatInfo.code.toUpperCase()}:${amount}`,
        })
      : null;

    const actionQuery = new URLSearchParams({ merchant, amount, currency, label, item: message, mint });
    const blinkUrl = checkoutOrigin(req) + "/api/actions/pay?" + actionQuery;

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(
      JSON.stringify({
        ok: true,
        generatedAt: new Date().toISOString(),
        token: {
          mint,
          symbol,
          name: tokenName,
          image: tokenImage,
          gtScore,
          priceUsd: quote.tokenPriceUsd,
          change24h: priceChange24h,
        },
        fiat: fiatInfo,
        merchant: {
          wallet: merchant,
          label,
          message,
        },
        quote,
        topPools: pools.slice(0, 3),
        payment: {
          solanaPayUri: solanaPaySelectedTokenUri,
          solanaPayUsdcUri: solanaPayDirectUsdcUri,
          jupiterSwapUrl: quote.status === "BLOCKED" || isDirectUsdc ? null : buildJupiterSwapUrl(mint),
          blinkUrl,
        },
        provenance,
      })
    );
  } catch {
    fail(res, 503, "A live quote is unavailable. Please retry.");
  }
}
