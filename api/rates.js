import { cgFetch } from "../lib/coingecko.js";
import { CURATED_TOKENS, FIAT_CURRENCIES, MERCHANT_PRESETS } from "../lib/tokens.js";

export default async function handler(req, res) {
  try {
    const currencies = FIAT_CURRENCIES.map((c) => c.code).join(",");
    const mints = CURATED_TOKENS.map((t) => t.mint).join(",");

    const [fxRes, tokenPricesRes] = await Promise.all([
      cgFetch(`/simple/price?ids=usd-coin,solana&vs_currencies=${currencies}&include_24hr_change=true`, 30_000),
      cgFetch(`/onchain/simple/networks/solana/token_price/${mints}?include_24hr_price_change=true`, 30_000),
    ]);

    const usdcRates = fxRes.data?.["usd-coin"] || {};
    const solRates = fxRes.data?.solana || {};
    const priceMap = tokenPricesRes.data?.data?.attributes?.token_prices || {};
    const changeMap = tokenPricesRes.data?.data?.attributes?.h24_price_change_percentage || {};

    const fiatRates = FIAT_CURRENCIES.map((c) => ({
      ...c,
      perUsdc: Number(usdcRates[c.code] || 0),
      perSol: Number(solRates[c.code] || 0),
      change24h: Number((usdcRates[`${c.code}_24h_change`] || 0).toFixed(2)),
    }));

    const tokens = CURATED_TOKENS.map((t) => {
      const p = Number(priceMap[t.mint] || 0);
      const chgRaw = changeMap[t.mint];
      const chg = chgRaw !== undefined && chgRaw !== null ? Number(Number(chgRaw).toFixed(2)) : null;
      return {
        ...t,
        priceUsd: p > 0 ? p : t.symbol === "USDC" ? Number(usdcRates.usd) || null : null,
        change24h: chg,
      };
    });

    const payload = {
      ok: true,
      generatedAt: new Date().toISOString(),
      usdcUsdPrice: Number(usdcRates.usd) || null,
      fiatRates,
      tokens,
      presets: MERCHANT_PRESETS,
      provenance: [
        { endpoint: fxRes.endpoint, cached: fxRes.cached, fetchedAt: fxRes.fetchedAt },
        { endpoint: tokenPricesRes.endpoint, cached: tokenPricesRes.cached, fetchedAt: tokenPricesRes.fetchedAt },
      ],
    };

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(payload));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "Live rates are unavailable. Please retry." }));
  }
}
