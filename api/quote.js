import { cgFetch } from "../lib/coingecko.js";
import { FIAT_CURRENCIES, TOKEN_BY_MINT, USDC_MINT, SOL_MINT } from "../lib/tokens.js";
import {
  evaluatePaymentQuote,
  buildSolanaPayUri,
  buildJupiterSwapUrl,
} from "../lib/quote-engine.js";

function parseQuery(req) {
  const url = new URL(req.url, "http://localhost");
  return url.searchParams;
}

export default async function handler(req, res) {
  try {
    const q = parseQuery(req);
    const amount = Number(q.get("amount") || 12500);
    const currency = (q.get("currency") || "krw").toLowerCase();
    const mint = (q.get("mint") || SOL_MINT).trim();
    const merchant = (q.get("merchant") || "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg").trim();
    const label = (q.get("label") || "Seoul Roasters").trim();
    const message = (q.get("message") || "PayAnySol Checkout").trim();

    if (!Number.isFinite(amount) || amount <= 0) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ ok: false, error: "Invalid positive amount required." }));
      return;
    }

    const fiatInfo = FIAT_CURRENCIES.find((c) => c.code === currency) || FIAT_CURRENCIES[0];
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
    const fiatPerUsdc = Number(usdcData[fiatInfo.code] || 1);
    const usdcUsdPrice = Number(usdcData.usd || 1);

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
    const symbol = (knownToken?.symbol || infoAttrs.symbol || `${mint.slice(0, 4)}…${mint.slice(-4)}`).toUpperCase();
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
          basePriceUsd: Number(a.base_token_price_usd || 0),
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

    const solanaPaySelectedTokenUri = quote.tokenAmount
      ? buildSolanaPayUri({
          merchant,
          amount: quote.tokenAmount,
          mint,
          label,
          message: `${message} (${fiatInfo.symbol}${amount} ${fiatInfo.code.toUpperCase()} in ${symbol})`,
          memo: `PayAnySol:${symbol}:${fiatInfo.code.toUpperCase()}:${amount}`,
        })
      : solanaPayDirectUsdcUri;

    const host = req.headers?.host || "payanysol.vercel.app";
    const proto = host.startsWith("127.0.0.1") || host.startsWith("localhost") ? "http" : "https";
    const blinkUrl = `${proto}://${host}/api/actions/pay?merchant=${encodeURIComponent(merchant)}&amount=${encodeURIComponent(amount)}&currency=${encodeURIComponent(fiatInfo.code)}&label=${encodeURIComponent(label)}&mint=${encodeURIComponent(mint)}`;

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
          jupiterSwapUrl: buildJupiterSwapUrl(mint),
          blinkUrl,
        },
        provenance,
      })
    );
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: err.message }));
  }
}
