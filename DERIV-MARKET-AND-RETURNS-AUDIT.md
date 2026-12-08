# Deriv market and quote alignment audit

## Scope
Reviewed the supplied Kipcore Hedging source ZIP, primarily `public/index.html`, `README.md`, `AGENTS.md`, and the included regression tests. The Deriv App ID in the source already equals `34Q9naZkom6FvX9NFuSEI`.

## Findings
- The app already uses Deriv's `active_symbols` response to construct its market selectors after account connection.
- It already requests `contracts_for` for the selected symbol and validates the selected contract types and durations before trading.
- It already obtains per-leg prices using Deriv `proposal` requests.
- It already uses Deriv's `ask_price` and `payout` to calculate potential profit, and uses Deriv contract updates for realised results.
- Previously, a failed/empty active-symbol lookup silently retained the bundled market selector list. That could show stale markets while appearing usable.
- The quote preview showed potential payout and profit, but did not separately show total return as a percentage of purchase price.

## Changes made
1. Removed the bundled symbol-name fallback from live market discovery. The current catalogue now accepts Deriv's `underlying_symbol` and `underlying_symbol_name` fields and de-duplicates symbols.
2. If the live catalogue request fails or returns no recognisable symbols, the market selectors are cleared and disabled. Trading validation also blocks purchases unless the selected symbol is present in the current Deriv catalogue.
3. The authenticated connection only starts the live tick feed and contract-offering lookup after the live market catalogue loads successfully.
4. Added a separate total-return display to each Deriv proposal preview:
   - Purchase price = Deriv `ask_price`
   - Potential payout = Deriv `payout`
   - Potential profit = `payout - ask_price`
   - Net ROI = `(payout - ask_price) / ask_price × 100`
   - Total return = `payout / ask_price × 100`
5. Updated project documentation and the mock trade test setup for the live-catalogue requirement.

## Verification
- `node tests/chart/countdown-quotes.mjs` — passed, including the new total-return assertion.
- `node tests/trade-types/mockbuy.mjs` — passed all six mock BUY BOTH scenarios. The mock socket is used; no live trades were submitted.
- `node tests/combined-profit/mock.mjs` — run was started, and its displayed checks passed through the mixed-contract test section, but the process did not finish before the execution timeout. This is not recorded as a full pass.
- No real-money or demo purchase was submitted.
- A live current-market snapshot and account-specific proposal verification still require connecting the app to Deriv. The market catalogue is deliberately fetched at runtime instead of treating the ZIP's older `active.json` snapshot as today's official list.

## Deriv API references
- Active symbols: https://developers.deriv.com/docs/data/active-symbols/
- Contracts for symbol: https://developers.deriv.com/docs/data/contracts-for/
- Price proposal: https://developers.deriv.com/docs/trading/proposal/
- PAT authentication: https://developers.deriv.com/docs/intro/authentication/
- Options WebSocket OTP: https://developers.deriv.com/docs/options/websocket/
