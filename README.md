# PayAnySol

**Pay in Any Liquid Solana Token — Merchants Price in Local Currency (`KRW`, `EUR`, `GBP`, `PHP`, `MYR`, `NGN`, `JPY`, `USD`, `CAD`, `AUD`, `SGD`, `INR`) & Settle in USDC.**

Built from scratch during **Long Tail: A CoinGecko API × Superteam Solana Hackathon** (*Consumer Apps* track, Dec 2026).

- **Live Production App:** https://payanysol.vercel.app
- **Solana Blink Manifest (`/actions.json`):** https://payanysol.vercel.app/actions.json
- **Live Sample Payment Blink API:** https://payanysol.vercel.app/api/actions/pay?amount=12500&currency=krw&label=Seoul+Roasters

---

## Why PayAnySol?

Everyday merchants want to price coffee, surf rentals, or vinyl records in their **local currency** (`₩12,500 KRW`, `£14.50 GBP`, `₱1,850 PHP`, `€49 EUR`, `RM 38 MYR`, `₦28,000 NGN`) and receive predictable **USDC** — without worrying about crypto volatility. Everyday customers want to pay with **whatever Solana token they already hold** (`SOL`, `USDC`, `USDT`, `JUP`, `BONK`, `JitoSOL`, `mSOL`, `WIF`, `PYTH`, `RAY`, or any pasted Solana mint) without decoding DeFi jargon or accidentally losing 10% to a shallow pool.

**PayAnySol** hides the complexity behind a calm, 2-mode consumer interface (`Checkout` + `Create Request`) where anyone new to crypto gets an instant, plain-English answer:

1. **Exact Live Local-Currency Quote:** Converts 12 global currencies to USDC and your chosen Solana token in real time using CoinGecko Pro API.
2. **Plain-English Payment Safety Check (`Ready to pay` / `Small pool` / `Not recommended`):** Inspects live Solana DEX liquidity depth, constant-product swap cost, and CoinGecko GT Security Score before you pay — blocking illiquid or risky tokens automatically.
3. **Wallet Coverage Detection:** Connect Phantom / Solflare (or preview a sample wallet) to see live Solana Mainnet RPC balances and green `✓ Covers bill` tags on tokens that can pay the bill immediately.
4. **Real Scannable Solana Pay QR & Blinks:** Generates spec-compliant `solana:` Transfer Request QR codes (independently decoder-verified across QR Versions 1–12), shareable checkout links, Jupiter swap handoffs, and live Solana Actions / Blinks (`/actions.json` + `/api/actions/pay`).

---

## Screenshots (Live Production)

### 1. Customer Checkout — Local Currency (`₩12,500 KRW` → `9.50 USDC`), Live Solana Token Quote & Scannable Solana Pay QR
![Customer Checkout](docs/01_checkout_krw_sol.png)

### 2. Live Solana Wallet Coverage (`✓ Covers bill`) & Solana Blink JSON Action Preview (`£14.50 GBP`)
![Wallet Coverage and Solana Blink](docs/02_wallet_coverage_blink.png)

### 3. Merchant POS Mode (`Create Request`) — Price in 12 Local Currencies & Generate Instant QR + Payment Link
![Merchant POS](docs/03_merchant_pos.png)

### 4. Mobile Checkout (`390px` Viewport — Zero Overflow)
![Mobile Checkout](docs/04_mobile_checkout.png)

---

## How CoinGecko API is used

All CoinGecko Pro API calls run strictly **server-side** (`api/*.js` and `lib/coingecko.js`) using `COINGECKO_PRO_API_KEY` from environment variables (never committed to git and never exposed to browser clients). Every live endpoint path and UTC timestamp is visible inside the UI's collapsible **Live Data Sources** footer.

| Feature | CoinGecko Pro API Endpoint |
| :--- | :--- |
| Live 12-Currency Fiat FX Rates (`KRW, USD, EUR, GBP, JPY, PHP, MYR, NGN, CAD, AUD, SGD, INR`) | `GET /simple/price?ids=usd-coin,solana&vs_currencies=usd,krw,eur,gbp,jpy,cad,aud,myr,ngn,php,sgd,inr&include_24hr_change=true` |
| Live Solana Token Prices & 24h Changes | `GET /onchain/simple/networks/solana/token_price/{mints}?include_24hr_price_change=true` |
| Pre-Payment Liquidity Depth & Swap Impact Check | `GET /onchain/networks/solana/tokens/{mint}/pools?include=dex&page=1` |
| Pre-Payment Token Security Check (GT Score) | `GET /onchain/networks/solana/tokens/{mint}/info` |
| Connected Wallet USD Balance Pricing | `GET /onchain/simple/networks/solana/token_price/{walletMints}?include_24hr_price_change=true` |

---

## How Solana is used

1. **Official Solana Pay Transfer Request URIs & Scannable QR Codes (`lib/quote-engine.js`, `public/qr.js`):** Generates spec-compliant `solana:<merchant>?amount=...&spl-token=...&label=...&message=...&memo=...` URIs rendered by a zero-dependency Reed-Solomon QR SVG generator verified against an independent QR decoder (`quirc`), supporting both direct USDC settlement and selected-token transfers in Phantom / Solflare mobile wallets.
2. **Phantom / Solflare Browser Wallet Connect & Live Solana Mainnet RPC (`api/wallet.js`):** Reads live `getBalance` + `getTokenAccountsByOwner` directly from Solana Mainnet RPC and prices holdings with CoinGecko Pro API to highlight which tokens in the customer's wallet cover the bill.
3. **Solana Actions / Blinks (`/actions.json` + `/api/actions/pay`):** Serves CORS-compliant Solana Action metadata with 3 live payment buttons (`Pay USDC`, `Pay SOL`, `Pay with Selected Token`) priced dynamically in the merchant's local currency.
4. **Jupiter Swap-to-USDC Handoff:** Pre-fills 1-click Jupiter swap URLs (`jup.ag/swap/{inputMint}-USDC`) when paying with non-USDC tokens.

---

## Run Locally in 15 Seconds (Zero External Dependencies)

Requires **Node.js 20+** and a CoinGecko Pro / Analyst API key (no `npm install` needed).

```bash
git clone https://github.com/webinstudio-plugins/payanysol.git
cd payanysol

# 1. Copy example env and set your CoinGecko Pro API key
cp .env.example .env.local
# Edit .env.local -> COINGECKO_PRO_API_KEY=CG-...

# 2. Run quote, swap impact & Solana Pay URI unit tests
npm test

# 3. Start the server
npm start
# Open http://127.0.0.1:3102
```

---

## Deploy Free on Vercel

This repository includes `vercel.json` and standard Node.js serverless handlers in `api/`:

1. Import `webinstudio-plugins/payanysol` in Vercel.
2. Add Environment Variable `COINGECKO_PRO_API_KEY` (stored as Secret).
3. Deploy — the web UI, `/api/*` handlers, and `/actions.json` go live automatically.

---

## Disclaimer & Attribution

PayAnySol quotes live DEX prices and estimates swap price impact for informational and payment-request convenience; actual onchain swap execution depends on live DEX liquidity at confirmation time.

Market & onchain data powered by [CoinGecko API](https://www.coingecko.com/en/api).
