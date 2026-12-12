import { FIAT_CURRENCIES, SOL_MINT, MERCHANT_PRESETS } from "./tokens.js";

const base58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function isAddress(value) {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(value)) return false;
  let number = 0n;
  for (const c of value) number = number * 58n + BigInt(base58.indexOf(c));
  const size = number ? Math.ceil(number.toString(2).length / 8) : 0;
  return size + value.match(/^1*/)[0].length === 32;
}

export function checkoutFields(req) {
  const q = new URL(req.url, "http://localhost").searchParams;
  const amount = Number(q.get("amount") ?? 12500);
  const currency = (q.get("currency") ?? "krw").toLowerCase();
  const fiatInfo = FIAT_CURRENCIES.find(c => c.code === currency);
  const merchant = (q.get("merchant") ?? MERCHANT_PRESETS[0].merchantWallet).trim();
  const mint = (q.get("mint") ?? SOL_MINT).trim();
  const label = (q.get("label") ?? "Seoul Roasters").trim();
  const message = (q.get("message") ?? q.get("item") ?? "PayAnySol Checkout").trim();
  if (!fiatInfo || !Number.isFinite(amount) || amount <= 0 ||
      !isAddress(merchant) || !isAddress(mint) || !label || !message ||
      label.length > 80 || message.length > 160) return null;
  return { amount, currency, fiatInfo, merchant, mint, label, message };
}

// External links must always point back to the checkout, even with an unexpected Host header.
export function checkoutOrigin(req) {
  const host = req.headers?.host || "";
  return /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
    ? "http://" + host : "https://payanysol.vercel.app";
}

export function fail(res, status, message) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify({ ok: false, message, error: message }));
}
