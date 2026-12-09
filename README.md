# Market Pulse

An installable iPhone dashboard for market breadth, macro regime, ETF screens,
industry relative-strength rankings, and the US economic/earnings calendar.

Open **https://patr1cklok.github.io/market-breadth/** in Safari, then
**Share → Add to Home Screen**.

- Two top-menu sections:
  - **Market Pulse** — RRG quadrants, HK/US breadth, sector-ETF EMA21/50
    breadth, economic quadrants, macro data, market strength, sector/theme
    ETFs, HK/US industry RS.
  - **News & ER** — this/next week US economic events and earnings, EPS and
    reaction %.
- Static files only; `data.json` is regenerated from a private dashboard and
  published here. Market data only — no trades, positions or account details.
- The refresh button reloads the latest published `data.json`; the service
  worker keeps the last copy available offline.
