# KIPCORE Hedging

A single-page Deriv Options trading tool. Connect with a Deriv Personal Access Token (PAT) to submit two opposing orders (BUY BOTH), each with its own contract duration, with hedge recovery, automation triggers, P/L limits and Smart Martingale. Both orders are sent back-to-back on one WebSocket without waiting for the first reply. Deriv processes them separately; simultaneous opening is not guaranteed.

## Technology
- Plain HTML/CSS/JavaScript in `public/index.html`. There's no build step or framework.
- Deriv Options API: REST (`api.derivws.com`) for accounts and OTP, then an authenticated WebSocket for `contracts_for`, `proposal`, `buy`, `proposal_open_contract`, `sell` and `portfolio`.
- Hosted on Netlify (`netlify.toml` sets the publish directory and security headers).

## Run locally
Serve the `public/` folder with any static server, for example `npx serve public`, or use `netlify dev`.

## Live candle chart
A compact black candlestick chart sits between Position #1 (BUY) and Position #2 (SELL). It follows the Symbol dropdown and defaults to one-minute candles. The timeframe control above the chart changes only the chart, not either contract's duration.
- On connect, symbol change or timeframe change, KipCore loads 120 candles with Deriv's `ticks_history`, then updates the forming candle from the live tick feed the page already uses for **Live price**. Timeframe changes reuse the tick subscription.
- The large countdown above the chart uses the opening timestamp from Deriv's candle history and a periodically synchronized Deriv server clock. It rolls over at the next candle boundary and shows a dash when there is no recent live tick or reliable clock sample.
- The orange dashed **barrier** line comes only from Deriv. While a pair is open it is the contract's own `barrier`/`high_barrier`/`low_barrier` from `proposal_open_contract`. Otherwise, for legs whose contract takes a price barrier (Higher/Lower, Touch/No Touch, Ends/Stays Between, Goes Outside), it is the barrier in Deriv's `proposal` for that leg's settings. That proposal is requested again whenever the contract, barrier, duration, stake or symbol changes. Contracts without a barrier show no line.
- The chart is read-only and never buys.

Live chart test (real Deriv market data, nothing is traded): `cd tests/chart && node live.mjs`.

## Deriv quotes and market verification
- Each position displays a read-only, account-specific Deriv proposal for its settings. Contract price is Deriv's `ask_price`; potential payout is separate from net profit (`payout − ask_price`), net ROI (`net profit ÷ ask_price`) and total return (`payout ÷ ask_price`). An unavailable proposal shows no invented figures. Purchase orders still fetch their own fresh proposals on the authenticated socket.
- On every authenticated account connection, Kipcore now requests `active_symbols: 'brief'` from Deriv and rebuilds the market-group, market-type and symbol selectors from the returned live catalogue. This removes the dependency on a manually maintained symbol list. If Deriv's live catalogue cannot be loaded or parsed, the market selectors are cleared and trading is blocked rather than silently using stale bundled symbols. For each selected symbol, Kipcore still calls `contracts_for`; the two selected contract types and durations are validated against Deriv's actual offerings before quoting or buying. Active-symbol discovery does not imply every contract type is available on every market.
- Public USD 1.00 proposals succeeded for all 26 selectable contract types on Volatility 50 with offered settings. This did not authenticate demo or real accounts or verify account-specific prices, trading or settlement. The supplied source uses a Deriv PAT and OTP for both modes; it did not include a separate OAuth redirect flow.
- Local regression cases for countdown boundaries, quote math and stale quote rejection: `node tests/chart/countdown-quotes.mjs`.

## Combined Profit Monitor
This is a separate panel below automation. It never buys. It monitors any number of contracts you opened manually on Deriv, of any contract type: Rise/Fall, Higher/Lower, Touch, Ends/Stays Between, digits, accumulators, multipliers, turbos, vanillas and others.
- Add a contract by ID, or load your open positions (`portfolio`) and tick the ones to monitor together. Each card shows the contract type, ID, market, buy price, live resale price, P/L, original and remaining duration (seconds, minutes, hours, days or ticks), expiry, resale eligibility and Deriv status. **Remove from monitor** never sells.
- **Combined P/L = sum of every selected contract's P/L.** Closed contracts count with their Deriv-confirmed result. Nothing is sold below the target (default **+0.10**, adjustable, minimum +0.01).
- When the target is reached, each open contract gets a **minimum sell price** (Deriv `sell.price`). Together those minimums cover the purchase cost plus the target, so Deriv refuses a sale rather than filling it lower. The sells are sent back-to-back, each reply is checked, and the result is reconciled from Deriv's confirmed sale proceeds.
- A partial close is kept and shown. Only the contracts still open are managed afterwards, and a closed contract is never sold again.
- Resale eligibility comes only from Deriv (`is_valid_to_sell` / `validation_error`, and the `sell` reply itself). Refusals are shown with Deriv's exact message and code.

Mock test: `cd tests/combined-profit && node mock.mjs`. It uses a simulated Deriv socket with 49 scenarios, and nothing is traded.

## Trade-type tests
`tests/trade-types/` contains Node 22 scripts that run the app's own request-building code against Deriv's public WebSocket:
- `node cf.mjs` writes `cf.json`, the contracts Deriv offers for every symbol in the app.
- `node run2.mjs ../../public/index.html final` runs a proposal test for every trade type on every market, both legs.
- `node mockbuy.mjs` checks purchase construction and contract monitoring against a mock socket, so nothing is bought.

## Backup
Before the trade-type fixes, the original files were saved in `backup/`.

## Search engine optimisation (SEO)
The live site is `https://kipcorehedging.netlify.app/`. Every SEO file is static and free, with no paid API.
- `public/index.html` `<head>`: the title, meta description and keywords, a canonical URL, robots directives, Open Graph and Twitter cards, favicons, the web app manifest, and JSON-LD structured data (`WebSite`, `Organization`, `SoftwareApplication`, `WebPage`, `FAQPage`). The FAQ in the JSON-LD matches the visible FAQ.
- The page body has a static `<header class="brand">` with the page's only `<h1>`, and a static `<section class="about">` describing Kipcore Hedging. Search engines can read both without running JavaScript. The trading markup, CSS and script are untouched.
- `public/robots.txt` allows every crawler and links the sitemap. `public/sitemap.xml` lists the home page. `public/404.html` returns a real 404 and is `noindex`.
- Icons: `favicon.svg`, `favicon.ico`, `favicon-48x48.png`, `apple-touch-icon.png`, `icon-192.png`, `icon-512.png`. The social share image is `og-image.png` (1200×630).
- To add a Google Search Console HTML-tag verification code, replace the commented `google-site-verification` line in the `<head>`.
- `deploy/` has two ZIPs. `kipcore-hedging-netlify-drop.zip` holds the publish folder plus a `_headers` copy of the `netlify.toml` headers, for drag-and-drop deploys. `kipcore-hedging-full-source.zip` is the whole project.
