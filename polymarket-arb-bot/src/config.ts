import dotenv from 'dotenv';
dotenv.config();

function envStr(key: string, fallback: string): string {
  return process.env[key] ?? fallback;
}

function envNum(key: string, fallback: number): number {
  const v = process.env[key];
  return v ? Number(v) : fallback;
}

function envBool(key: string, fallback: boolean): boolean {
  const v = process.env[key];
  if (!v) return fallback;
  return v.toLowerCase() === 'true';
}

export const config = {
  // Sports API
  rapidApiKey: envStr('RAPIDAPI_KEY', ''),
  rapidApiHost: envStr('RAPIDAPI_HOST', 'api-football-v1.p.rapidapi.com'),

  // Polymarket
  polygonPrivateKey: envStr('POLYGON_PRIVATE_KEY', ''),
  polymarketApiKey: envStr('POLYMARKET_API_KEY', ''),
  polymarketClobUrl: 'https://clob.polymarket.com',
  polymarketGammaUrl: 'https://gamma-api.polymarket.com',

  // Bot settings
  paperTrade: envBool('PAPER_TRADE', true),
  maxTradeSizeUsdc: envNum('MAX_TRADE_SIZE_USDC', 10),
  minEdgeThreshold: envNum('MIN_EDGE_THRESHOLD', 0.05),
  pollIntervalMs: envNum('POLL_INTERVAL_MS', 2000),
  logLevel: envStr('LOG_LEVEL', 'info'),

  // Safety
  sessionStopLossUsdc: 20,
  maxBankrollFraction: 0.05, // Kelly cap: 5% of bankroll
  minTradeUsdc: 1,
  tradeCooldownMs: 15_000,
  noTradeLastMinutes: 5, // Don't trade in last 5 min of match (90 - 5 = 85)

  // Derived from CLI flags
  dryRun: false,
  liveFlag: false,
} as const;

// Mutable runtime overrides applied during startup
export function applyCliFlags(args: string[]): void {
  if (args.includes('--dry-run')) {
    (config as any).dryRun = true;
  }
  if (args.includes('--live')) {
    (config as any).liveFlag = true;
  }
}

export function isLiveTrading(): boolean {
  return !config.paperTrade || (config.liveFlag && !config.paperTrade);
}

export function isPaperTrading(): boolean {
  // Paper trading unless both env var is false AND --live flag is passed
  if (config.dryRun) return true;
  return config.paperTrade || !config.liveFlag;
}
