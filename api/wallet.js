import { isAddress } from "../lib/checkout.js";
import { cgFetch } from "../lib/coingecko.js";
import { SOL_MINT, TOKEN_BY_MINT } from "../lib/tokens.js";

const RPC_URL = process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com";
const TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

async function rpcCall(method, params) {
  const res = await fetch(RPC_URL, {
    method: "POST",
    signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  if (!res.ok) throw new Error(`Solana RPC ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(json.error.message || "Solana RPC error");
  return json.result;
}

export default async function handler(req, res) {
  try {
    const url = new URL(req.url, "http://localhost");
    const address = (url.searchParams.get("address") || "").trim();
    if (!isAddress(address)) {
      res.statusCode = 400;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify({ ok: false, error: "Please provide a valid Solana wallet address." }));
      return;
    }

    const [balRes, tokRes] = await Promise.all([
      rpcCall("getBalance", [address, { commitment: "confirmed" }]),
      rpcCall("getTokenAccountsByOwner", [
        address,
        { programId: TOKEN_PROGRAM_ID },
        { encoding: "jsonParsed" },
      ]),
    ]);

    const solAmount = (balRes?.value || 0) / 1e9;
    const holdings = [
      {
        mint: SOL_MINT,
        symbol: "SOL",
        name: "Solana",
        amount: solAmount,
      },
    ];

    for (const acc of tokRes?.value || []) {
      const info = acc?.account?.data?.parsed?.info;
      const amt = Number(info?.tokenAmount?.uiAmount || 0);
      if (amt > 0 && info?.mint) {
        const known = TOKEN_BY_MINT[info.mint];
        holdings.push({
          mint: info.mint,
          symbol: known?.symbol || `${info.mint.slice(0, 4)}…${info.mint.slice(-4)}`,
          name: known?.name || "SPL Token",
          amount: amt,
        });
      }
    }

    const mintsToPrice = holdings.slice(0, 20).map((h) => h.mint);
    const priceRes = await cgFetch(
      `/onchain/simple/networks/solana/token_price/${mintsToPrice.join(",")}?include_24hr_price_change=true`,
      30_000
    );
    const priceMap = priceRes.data?.data?.attributes?.token_prices || {};

    let totalValueUsd = 0;
    const enriched = holdings
      .map((h) => {
        const priceUsd = Number(priceMap[h.mint] || 0);
        const valueUsd = Number((h.amount * priceUsd).toFixed(2));
        totalValueUsd += valueUsd;
        return { ...h, priceUsd, valueUsd };
      })
      .sort((a, b) => b.valueUsd - a.valueUsd);

    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(
      JSON.stringify({
        ok: true,
        address,
        totalValueUsd: Number(totalValueUsd.toFixed(2)),
        holdings: enriched,
        provenance: [
          {
            endpoint: "Solana Mainnet RPC (getBalance + getTokenAccountsByOwner)",
            cached: false,
            fetchedAt: new Date().toISOString(),
          },
          {
            endpoint: priceRes.endpoint,
            cached: priceRes.cached,
            fetchedAt: priceRes.fetchedAt,
          },
        ],
      })
    );
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: "Balance unavailable. Please retry." }));
  }
}
