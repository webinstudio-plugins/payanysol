import { cgFetch } from "../lib/coingecko.js";
import { FIAT_CURRENCIES, TOKEN_BY_MINT, SOL_MINT } from "../lib/tokens.js";
import { convertFiatToUsdc } from "../lib/quote-engine.js";

export default async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, Content-Encoding, Accept-Encoding");

  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    const url = new URL(req.url, "http://localhost");
    const amount = Number(url.searchParams.get("amount") || 12500);
    const currency = (url.searchParams.get("currency") || "krw").toLowerCase();
    const label = (url.searchParams.get("label") || "Seoul Roasters").trim();
    const merchant = (url.searchParams.get("merchant") || "vines1vzrYbzLMRdu58ou5XTby4qAqVRLmqo36NKPTg").trim();
    const mint = (url.searchParams.get("mint") || SOL_MINT).trim();

    const fiatInfo = FIAT_CURRENCIES.find((c) => c.code === currency) || FIAT_CURRENCIES[0];
    const tokenInfo = TOKEN_BY_MINT[mint] || { symbol: "SOL", name: "Solana" };

    const fxRes = await cgFetch(`/simple/price?ids=usd-coin,solana&vs_currencies=usd,${fiatInfo.code}`, 30_000);
    const usdcRate = Number(fxRes.data?.["usd-coin"]?.[fiatInfo.code] || 1);
    const solRate = Number(fxRes.data?.solana?.[fiatInfo.code] || 1);

    const usdcAmount = convertFiatToUsdc(amount, usdcRate);
    const solAmount = Number((amount / solRate).toFixed(4));

    const host = req.headers?.host || "payanysol.vercel.app";
    const proto = host.startsWith("127.0.0.1") || host.startsWith("localhost") ? "http" : "https";

    const payload = {
      type: "action",
      icon: "https://assets.coingecko.com/coins/images/4128/large/solana.png",
      title: `Pay ${label} · ${fiatInfo.symbol}${amount.toLocaleString()} ${fiatInfo.code.toUpperCase()}`,
      description: `Live CoinGecko rate: ${usdcAmount.toFixed(2)} USDC (~${solAmount} SOL). Merchant settles in USDC to ${merchant.slice(0, 6)}…${merchant.slice(-4)}. Liquidity verified via CoinGecko Pro API.`,
      label: `Pay ${usdcAmount.toFixed(2)} USDC`,
      links: {
        actions: [
          {
            label: `Pay ${usdcAmount.toFixed(2)} USDC`,
            href: `${proto}://${host}/?merchant=${encodeURIComponent(merchant)}&amount=${amount}&currency=${fiatInfo.code}&label=${encodeURIComponent(label)}&mint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`,
          },
          {
            label: `Pay ~${solAmount} SOL`,
            href: `${proto}://${host}/?merchant=${encodeURIComponent(merchant)}&amount=${amount}&currency=${fiatInfo.code}&label=${encodeURIComponent(label)}&mint=${SOL_MINT}`,
          },
          {
            label: `Pay with ${tokenInfo.symbol}`,
            href: `${proto}://${host}/?merchant=${encodeURIComponent(merchant)}&amount=${amount}&currency=${fiatInfo.code}&label=${encodeURIComponent(label)}&mint=${encodeURIComponent(mint)}`,
          },
        ],
      },
    };

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify(payload));
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ message: err.message }));
  }
}
