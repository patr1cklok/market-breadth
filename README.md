# Market Pulse — iPhone Dashboard

An installable market dashboard: breadth, macro regime, sector and industry
relative strength, ETF screens, and the US economic/earnings calendar. Static
HTML, CSS and JavaScript served by GitHub Pages, with one published data file.

**Live:** https://patr1cklok.github.io/market-breadth/

## Install on iPhone

1. Open the live link in **Safari**.
2. Tap the **Share** button (the square with an arrow).
3. Choose **Add to Home Screen**, then **Add**.

The app opens full-screen, caches its shell and last data snapshot for offline
use, and keeps the install tip dismissed after you close it.

## What it shows

Two sections, switched from the top menu:

**Market Pulse**

- RRG quadrant summary across market strength, sector and theme ETFs
- HK/US market breadth and EMA breadth
- Sector ETF EMA21/50 breadth: equal-weight % of each SPDR's holdings above
  each EMA, a 180-session chart, and an all-sector comparison table
- Economic quadrants and the latest macro data/trends
- Market strength by timeframe
- Sector and theme ETF performance screens
- HK/US industry RS rankings, searchable, with holdings

**News & ER**

- This week / next week US economic events and earnings ≥ $80B
- EPS estimates/actuals, beat/miss, and the earnings-reaction % (live
  after-hours reads are tagged)
- The tab's default filters as toggles: key economic events, hide 5-letter
  tickers

The refresh button reloads the latest published `data.json`; it does not
recompute on the phone.

## Data

`data.json` is generated from a private dashboard using Yahoo Finance, FRED,
Futu OpenD and SSGA daily holdings, then published here. It contains market
data only — no trades, positions, account numbers or balances.

## Files

| Path | Purpose |
| --- | --- |
| `index.html` | app shell, header, install tip |
| `app.css` | design tokens, bento grid, components |
| `app.js` | rendering, filters, inline SVG charts, PWA registration |
| `data.json` | published market snapshot |
| `manifest.webmanifest` | PWA metadata and icons |
| `sw.js` | app-shell and data cache |
| `icons/` | PWA, maskable and Apple touch icons |

## Local development

No build step — plain HTML, CSS and JavaScript.

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

Service workers need `localhost` or HTTPS. When shipping changed assets, bump
`VER` in `sw.js` so installed copies refresh.

## Notes

- Dark bento UI in the same visual family as
  [`px-size-cal`](https://github.com/patr1cklok/px-size-cal): GitHub dark
  palette, Inter, blue accent, 22px cards, safe-area-aware layout.
- Charts are inline SVG; no chart library.
- Market data compiled from public sources; not investment advice.
