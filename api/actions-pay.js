import { cgFetch } from "../lib/coingecko.js";
import { TOKEN_BY_MINT, SOL_MINT, USDC_MINT } from "../lib/tokens.js";
import { convertFiatToUsdc } from "../lib/quote-engine.js";
import { checkoutFields, checkoutOrigin, fail } from "../lib/checkout.js";
import { actionHeaders } from "../lib/action-headers.js";

export default async function handler(req, res) {
  actionHeaders(res);
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    return res.end();
  }
  if (!["GET", "POST"].includes(req.method)) return fail(res, 405, "Use GET or POST.");
  const fields = checkoutFields(req);
  if (!fields) return fail(res, 400, "Check the amount, currency and Solana addresses.");
  const { amount, currency, fiatInfo, merchant, label, mint, message } = fields;
  const base = checkoutOrigin(req);
  const params = new URLSearchParams({ merchant, amount, currency, label, item: message, mint });

  // The wallet presents an external link. Nothing is signed or sent by this endpoint.
  if (req.method === "POST") {
    return res.end(JSON.stringify({ type: "external-link", externalLink: base + "/?" + params }));
  }
  try {
    const fx = await cgFetch(`/simple/price?ids=usd-coin,solana&vs_currencies=${currency}`, 30_000);
    const usdc = convertFiatToUsdc(amount, fx.data?.["usd-coin"]?.[currency]);
    const sol = convertFiatToUsdc(amount, fx.data?.solana?.[currency]);
    const action = (name, token) => {
      const q = new URLSearchParams(params);
      q.set("mint", token);
      return { type: "external-link", label: name, href: base + "/api/actions/pay?" + q };
    };
    const choices = [
      action(`Review ${usdc} USDC`, USDC_MINT),
      action(`Review ~${sol} SOL`, SOL_MINT),
    ];
    if (mint !== SOL_MINT && mint !== USDC_MINT) {
      const token = TOKEN_BY_MINT[mint]?.symbol || mint.slice(0, 4) + "…" + mint.slice(-4);
      choices.push(action("Check " + token, mint));
    }
    res.end(JSON.stringify({
      type: "action",
      icon: base + "/payanysol.svg",
      title: `Pay ${label} · ${fiatInfo.symbol}${amount.toLocaleString("en-US", { maximumFractionDigits: 6 })} ${currency.toUpperCase()}`,
      description: `CoinGecko quote · ${usdc} USDC. Review the live rate and recipient ${merchant.slice(0, 6)}…${merchant.slice(-4)} in PayAnySol before opening your wallet.`,
      label: "Review payment",
      links: { actions: choices },
    }));
  } catch {
    fail(res, 503, "A live exchange rate is required. Please retry.");
  }
}
