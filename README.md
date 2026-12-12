# PayAnySol

**Price a bill in local currency. See the tokens that cover it. Scan a Solana Pay request for the asset the shop accepts.**

[Open checkout](https://payanysol.vercel.app) · [Action manifest](https://payanysol.vercel.app/actions.json) · [Sample action](https://payanysol.vercel.app/api/actions/pay?amount=12500&currency=krw&label=Seoul+Roasters) · [Powered by CoinGecko API](https://www.coingecko.com/en/api)

Long Tail Hackathon · Superteam × CoinGecko · Consumer Apps

![Seoul Roasters checkout with a KRW bill, token prices and a Solana Pay code](docs/01_checkout_krw_sol.png)

## Try a bill

1. Choose the Seoul coffee bill, then switch to the London bakery. The price stays in the merchant’s currency. The USDC equivalent follows the latest quote.
2. Pick one of ten tokens or paste a Solana mint. Check pool depth, estimated swap cost and the GT score when available. **Load Sample Wallet** reads a public address. No extension is needed.
3. **Selected Token** requests a direct transfer of that token. **Direct USDC** requests USDC. Jupiter opens a separate swap flow. Review the recipient, mint, amount and network costs in your wallet.
4. Open **Create Request** to set a price in one of twelve currencies, enter a receiving wallet and copy the checkout or Action URL. The presets use a demonstration address. **Do not send funds to the demo address.**

## How a quote reaches the QR

The browser calls same-origin Node handlers. Only the server attaches the CoinGecko Pro key. Expand **Live Data Sources** for paths, UTC fetch times and cache flags.

| Handler | Source | What the user sees |
| --- | --- | --- |
| `/api/rates` | `/simple/price` and onchain `/onchain/simple/networks/solana/token_price/{mints}` | USDC and SOL in 12 currencies, plus a batch of token prices |
| `/api/quote` | The price routes plus `/onchain/networks/solana/tokens/{mint}/pools` and `/info` | Token units, deepest returned pool, GT score and a payment check |
| `/api/wallet` | Solana mainnet `getBalance` and `getTokenAccountsByOwner`, then batch token prices | Balance coverage before fees and an approximate USD value for up to 20 priced holdings |
| `/api/actions/pay` | CoinGecko `/simple/price` | GET returns Action choices. POST returns an external link to review a repriced checkout. |

The quote engine divides the bill by the local price of one USDC. A direct token request uses the USD equivalent and token spot price. The swap estimate models a balanced constant-product pool and a 0.25% fee. It is displayed separately and never added to a direct payment. A missing token price, thin liquidity, high estimated impact or low GT score can block that token while leaving USDC available.

The QR is a [Solana Pay transfer request](https://solana.com/developers/docs/tools/solana-pay/overview). The wallet signs and submits any transfer. This app does not custody funds, perform automatic conversion, verify final settlement or guarantee a swap price.

## Run and test

Use Node.js 20 or newer. There are no third-party runtime dependencies.

```sh
git clone https://github.com/webinstudio-plugins/payanysol.git
cd payanysol
npm test
cp .env.example .env.local
# Supply your own CoinGecko Pro key in the ignored file or server environment.
npm start
```

Open [localhost:3102](http://127.0.0.1:3102). Tests use offline fixtures. Set `COINGECKO_PRO_API_KEY` in the server environment for live rates. `SOLANA_RPC_URL` optionally overrides the public mainnet endpoint. On Vercel, configure server secrets in project settings. Keep credentials out of public files and Git.

## Production walkthrough

![Wallet coverage with live Solana Action metadata](docs/02_wallet_coverage_blink.png)
![Creating a merchant request in euros](docs/03_merchant_pos.png)
<details>
<summary>Mobile checkout at 390 pixels</summary>

<img src="docs/04_mobile_checkout.png" alt="Mobile bill, token choices and checkout summary" width="390">

</details>
