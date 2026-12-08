# AGENTS.md

## Architecture
- The whole app is one file: `public/index.html` (inline CSS + one `<script>`). There is no bundler. Keep it that way.
- Auth: Deriv PAT plus the built-in `DERIV_APP_ID`. These are sent as headers to `api.derivws.com` REST. An OTP call returns the authenticated WebSocket URL.
- One live connection lives in `conn`. All WebSocket requests go through `send()`. There is deliberately no second socket: both legs are quoted and bought on the same authenticated `conn` (proposal IDs are tied to the socket that issued them).
- Every pair purchase (manual and automatic) uses `sendConcurrent()`, which serialises both `buy` requests and writes them back-to-back in one synchronous block without awaiting the BUY reply. It returns `sentAt` and `receivedAt` (`performance.now()`) per request.
- `logOpeningTimes()` logs each contract's own Deriv `purchase_time`/`start_time`/`transaction_id` and the opening-time difference in ms. Deriv only stamps whole seconds, so the server difference is exact to 1000 ms; the confirmation-arrival gap is logged as the finest real measurement. Never report the two openings as identical.
- Trade flow (`runPair`): `validateInputs` → `verifyBeforeTrade` → both `proposal` requests in parallel → both `buy` requests together (same socket, same tick) → `logOpeningTimes` → `watchContract` (`proposal_open_contract` subscribe) → `evaluatePairOutcome` / recovery panel.

## Live market catalogue
- After the authenticated account is verified, `loadActiveSymbols()` requests `active_symbols: 'brief'` from Deriv and `kcBuildMarketCatalogue()` rebuilds the market, submarket and symbol selectors from the returned `underlying_symbol`, `underlying_symbol_name`, `market`, `subgroup` and `submarket` fields. There is no bundled-market fallback: if discovery fails, the selectors are cleared and trading is blocked until a valid live catalogue is loaded.
- `contracts_for` remains the authority for per-symbol contract availability and duration limits. Never infer that every contract type is offered on every active market; keep `validateTradeTypes()` as the pre-quote/pre-buy gate.

## Trade-type compatibility layer
This is the section after `updateExtraContractFields`.
- `loadOfferings()` calls `contracts_for` on connect and on every symbol change. `setOfferings()` caches the result.
- `validateTradeTypes()` runs inside `validateInputs`. It blocks contract types the symbol doesn't offer, durations outside Deriv's min/max, and relative barriers on contracts over 24 h, which must be absolute.
- Each position has its own duration (`duration1`/`unit1` for Position #1, `duration2`/`unit2` for Position #2). There is no shared duration. `proposalRequest(n)`, `validateTradeTypes()`, `suggestBarriers(n)` and the recovery "Buy missing leg" all read the leg's own fields.
- `fitDuration()` calls `fitLegDuration(n)` for each leg, which changes that leg's duration only when Deriv doesn't accept it for that leg's contract type. It only runs on contract type or symbol change, and never while automation or a pair is running.
- Legs settle independently: each contract has its own `proposal_open_contract` subscription. The pair is finished (P/L, martingale, next automation cycle) only once both legs have settled.
- `suggestBarriers()` fills empty barrier fields, or fields KIPCORE filled earlier (`dataset.auto`), with Deriv's suggested barriers. Intraday two-barrier suggestions are widened by sqrt(duration / min duration), because Deriv's defaults are for the minimum duration.
- Rise/Fall and Even/Odd never send a barrier (`NO_USER_BARRIER_TYPES`). Deriv rejects CALL/PUT with a barrier ("Invalid barrier"). Native `HIGHER`/`LOWER` contract types exist in this API.
- High/Low Ticks take `selected_tick` (taken from the Barrier field) and exactly 5 ticks.

## Combined Profit Monitor (added feature)
- The block is self-contained and every name uses a `cpm` prefix. It sits just before `// ---------- UI wiring ----------`, and its panel is `<section class="cpm">` after the automation section. The only touch to existing code is one call to `cpmOnContract(...)` next to `handleContractUpdate(...)` in `onSocketMessage`.
- `cpm` is a single persistent object: `{state:'idle'|'monitoring'|'stopped'|'done', legs:[], closing, targetCents, …}`. Legs are added with `cpmAdd(id)` / `cpmAddMany(ids)` (validated with `proposal_open_contract`: the contract must exist on this account and not be sold or expired). They are streamed from the moment they're added, and removed with `cpmRemove(id)`, which never sells.
- Contract types are NOT restricted. `CPM_TYPE_NAMES` only supplies display names. Resale eligibility comes from Deriv's `is_valid_to_sell` / `validation_error`, and the `sell` reply is authoritative. `contracts_for` is fetched per symbol (`cpmLoadOffer`), but only for display (category, expiry type, duration range).
- `cpmLegPL(l)`: closed legs use Deriv-confirmed figures (`sell_price - buy_price`, `profit` for settled ones, or the sell receipt's `sold_for - buy_price`). Open legs use `min(profit, bid - buy)`. Combined P/L is the sum, in cents.
- `cpmPlan()` decides the close. It waits if any sell is in flight, any price is missing, an open leg is expired-but-unsettled, any open leg is not `is_valid_to_sell` (selling only some would leave the package unprotected), a leg's sell was refused less than `CPM_RETRY_MS` ago, or a price is older than `CPM_FRESH_MS` (that one is refreshed). Required proceeds = open legs' buy cost + target - realised P/L of closed legs. The spare amount (bids - required) is shared out in proportion to each bid, so the minimum prices add up to at least the required amount.
- `cpmClose()` sends `sell` with `price` = the leg's minimum via `sendConcurrent` (back-to-back writes, no awaiting), handles each reply on its own (`cpmSellResult`), then runs `cpmVerify`, which polls `proposal_open_contract` until sold legs report closed. A timed-out reply is resolved from Deriv's contract status, never by re-sending blindly. Partial closes are logged and kept. `cpmEvaluate` then manages only the open legs.
- `cpmComplete()` runs only when EVERY leg has a final Deriv status. It logs a reconciliation (cost, proceeds, P/L per leg) and says honestly whether the target was met.
- Never re-introduce `price:0` (sell at market) or "mandatory" re-sends for the combined close. That was the root cause of the negative-close bug: refused legs were re-sold at market after prices moved.
- Tests are in `tests/combined-profit/mock.mjs`. They use a mock socket that applies Deriv's documented minimum-price semantics. `backup/index.before-universal-cpm.html` is the file before this rewrite.

## Live candle chart (added feature)
- This is a self-contained block in which every name has a `kc` prefix. It sits just before `// ---------- UI wiring ----------`. Its markup is `<div class="kc" id="kcBox">` inside `.positions`, between the two `.position` divs, and the layout uses `grid-template-areas` (p1 kc p2, then p1 p2 / kc kc at 980px or less, then a single column at 480px or less).
- It hooks into existing code in exactly three places: `kcFeed(sym, tickSubscription, r.tick)` in `subscribeTicks()` (also called from its catch with an error text), `kcOnTick(msg.tick)` in the tick branch of `onSocketMessage`, and `kcOnContract(...)` next to `cpmOnContract(...)`. Every kc function catches its own errors so it can never break message handling.
- It reuses the single tick subscription and rejects ticks from an old symbol or subscription, as well as duplicate epochs. `kc.gen` and the connection identity guard history replies. Use the latest Deriv candle epoch as the boundary anchor and the selected `kc.gran` as the width. The countdown estimates current server time from Deriv's `time` response plus elapsed `performance.now()` time, never the browser wall clock. A timeframe switch reloads history without replacing the tick subscription or clearing open-contract barriers.
- The read-only proposal preview and pre-trade chart barriers share a debounced request through `proposalRequest(n,…)`, refreshed periodically while idle on the authenticated socket. Replies are scoped to the connection and the current leg inputs. Use `ask_price` and `payout` for preview math; show net profit/ROI and total return separately; never invent an estimate or reuse a preview proposal ID to buy. Open-contract barriers still take priority; relative barriers use Deriv's barrier minus spot and are drawn at the live price plus that offset.
- Test: `tests/chart/live.mjs`. It proxies the app's socket to Deriv's public market-data WebSocket and fails if any `buy` is sent.

## Conventions
- Make minimal, additive edits. Don't refactor or rename existing functions, and preserve PAT auth, the App ID, BUY BOTH, hedging, recovery and automation.
- Never execute real trades in tests. `tests/trade-types/mockbuy.mjs` uses a mock socket.
- `backup/` holds the pre-fix originals. It isn't published because the publish dir is `public/`.

## SEO (added)
- The `<head>` SEO tags and the JSON-LD `<script type="application/ld+json">` must stay BEFORE the app's `<script>`. The test harness extracts the app with a greedy `/<script>([\s\S]*)<\/script>/`, so there must be no `</script>` after the app script.
- `<header class="brand">` (before `.top`) and `<section class="about">` + `<footer class="sitefoot">` (before `</main>`) are static. Don't add inputs/selects there (the harness scans them). Keep the visible FAQ in sync with the `FAQPage` JSON-LD.
- Canonical URL, sitemap and robots point to `https://kipcorehedging.netlify.app/`. Update `lastmod` in `public/sitemap.xml` when content changes.
