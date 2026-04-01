# Polymarket Sports Latency Arbitrage Bot

A real-time sports latency arbitrage bot that monitors live football (soccer) matches and exploits the delay between sports data feeds and Polymarket odds updates.

## How It Works

1. **Data Feed**: Polls API-Football every 2 seconds for live match data (goals, red cards, penalties)
2. **Event Detection**: Parses state changes and detects significant events with confidence scoring
3. **Market Discovery**: Finds matching prediction markets on Polymarket via the CLOB API
4. **Fair Value Estimation**: Calculates expected win probabilities based on current score + time remaining using a Dixon-Coles inspired model
5. **Trade Execution**: If the Polymarket price is >5% away from estimated fair value, places a trade sized by Kelly Criterion
6. **Logging**: All events and trades are logged to a local SQLite database

### The Edge

Sports data APIs typically update 5-8 seconds before prediction market odds adjust. When a goal is scored, the bot:
- Detects the goal via API-Football within ~2 seconds
- Estimates the new fair win probability (e.g., 0-0 → 1-0 shifts home win from ~45% to ~65%)
- Checks if Polymarket still shows the old odds
- If edge > 5%, places a buy order at the stale price

## Setup

### Prerequisites

- Node.js 18+ 
- npm

### Installation

```bash
cd polymarket-arb-bot
npm install
```

### API Keys

1. **API-Football**: Sign up at [RapidAPI](https://rapidapi.com/api-sports/api/api-football) and get your key (free tier: 100 requests/day)
2. **Polymarket**: Get API credentials from [Polymarket CLOB docs](https://docs.polymarket.com)
3. **Polygon Wallet**: You need a private key for a Polygon wallet with USDC for live trading

### Configuration

Copy the example env file and fill in your keys:

```bash
cp .env.example .env
```

Edit `.env`:

```
RAPIDAPI_KEY=your_rapidapi_key
RAPIDAPI_HOST=api-football-v1.p.rapidapi.com
POLYGON_PRIVATE_KEY=your_polygon_private_key
POLYMARKET_API_KEY=your_polymarket_api_key
PAPER_TRADE=true
MAX_TRADE_SIZE_USDC=10
MIN_EDGE_THRESHOLD=0.05
POLL_INTERVAL_MS=2000
LOG_LEVEL=info
```

## Running

### Paper Trading (recommended to start)

```bash
npm run dev
```

This starts in paper trading mode by default. All trades are simulated and logged.

### Dry Run (no external API calls)

```bash
npm run dev -- --dry-run
```

Uses simulated match data and mock markets. Great for testing the dashboard and strategy logic.

### Live Trading

**WARNING: Live trading uses real money. Only enable after thorough paper trading.**

Set `PAPER_TRADE=false` in `.env` AND pass the `--live` flag:

```bash
npm run dev -- --live
```

Both conditions must be met to enable live trading.

## Dashboard

The terminal UI has four panels:

| Panel | Content |
|-------|---------|
| **Live Matches** (top-left) | Currently monitored fixtures with scores and match minute |
| **Trades & P&L** (top-right) | Session P&L, win rate, and recent trade list |
| **Event Log** (middle) | Real-time feed of detected events and trade signals |
| **Status Bar** (bottom) | Mode (PAPER/LIVE), API rate limit, last event |

**Color coding:**
- Green: profitable trades
- Red: losing trades  
- Yellow: paper trades / warnings

Press `q` or `Esc` to quit.

## Safety Features

1. **Paper trading by default** — `PAPER_TRADE=true` AND requires `--live` CLI flag for real trades
2. **Hard stop-loss** — Halts all trading if session losses exceed $20 USDC
3. **Trade cooldown** — 15-second cooldown per market after each trade
4. **No late-game trading** — Refuses trades in the last 5 minutes of a match
5. **Kelly Criterion sizing** — Max 5% of bankroll per trade, minimum $1 USDC
6. **Confidence filtering** — Only trades on events with >70% confidence score
7. **Edge threshold** — Only trades when estimated edge exceeds 5%
8. **Rate limit awareness** — Tracks API-Football daily request quota

## Architecture

```
src/
├── index.ts              # Entry point & orchestration
├── config.ts             # Configuration from .env + CLI flags
├── sports/
│   ├── fetcher.ts        # Polls API-Football for live match data
│   ├── parser.ts         # Detects events from state changes
│   └── types.ts          # TypeScript interfaces
├── polymarket/
│   ├── client.ts         # Polymarket CLOB API wrapper
│   ├── markets.ts        # Market discovery & caching
│   └── trader.ts         # Trade execution with Kelly sizing
├── strategy/
│   └── arbitrage.ts      # Fair value model & trade decision logic
├── db/
│   └── logger.ts         # SQLite event & trade logging
└── dashboard/
    └── ui.ts             # Terminal UI with blessed
```

## Risks & Disclaimers

- **This is experimental software.** Use at your own risk.
- **No guarantee of profit.** The latency edge may not exist or may be insufficient to overcome trading costs.
- **API rate limits.** The free tier of API-Football allows only 100 requests/day. Consider upgrading for serious use.
- **Market liquidity.** Polymarket sports markets may have thin orderbooks, leading to slippage.
- **Regulatory risk.** Prediction market trading may be restricted in your jurisdiction.
- **Model risk.** The win probability model is simplified. Real-world outcomes may differ significantly.
- **This bot is for educational and research purposes.** Always start with paper trading and never risk money you cannot afford to lose.
