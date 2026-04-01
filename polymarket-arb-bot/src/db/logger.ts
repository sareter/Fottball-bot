import Database from 'better-sqlite3';
import path from 'path';
import { GameEvent } from '../sports/types';
import { TradeExecution } from '../polymarket/trader';

export class DbLogger {
  private db: Database.Database;

  constructor(dbPath?: string) {
    const resolvedPath = dbPath ?? path.join(process.cwd(), 'arb-bot.db');
    this.db = new Database(resolvedPath);
    this.db.pragma('journal_mode = WAL');
    this.init();
  }

  private init(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fixture_id TEXT NOT NULL,
        type TEXT NOT NULL,
        team TEXT NOT NULL,
        minute INTEGER NOT NULL,
        score_home INTEGER NOT NULL,
        score_away INTEGER NOT NULL,
        confidence REAL NOT NULL,
        timestamp INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS trades (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        fixture_id TEXT NOT NULL,
        token_id TEXT NOT NULL,
        market_question TEXT NOT NULL,
        side TEXT NOT NULL,
        size REAL NOT NULL,
        entry_price REAL NOT NULL,
        expected_fair_value REAL NOT NULL,
        edge REAL NOT NULL,
        order_id TEXT,
        success INTEGER NOT NULL,
        paper INTEGER NOT NULL,
        pnl REAL DEFAULT 0,
        timestamp INTEGER NOT NULL
      );
    `);
  }

  logEvent(event: GameEvent): void {
    this.db
      .prepare(
        `INSERT INTO events (fixture_id, type, team, minute, score_home, score_away, confidence, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        event.fixtureId,
        event.type,
        event.team,
        event.minute,
        event.newScore.home,
        event.newScore.away,
        event.confidence,
        event.timestamp
      );
  }

  logTrade(trade: TradeExecution): void {
    this.db
      .prepare(
        `INSERT INTO trades (fixture_id, token_id, market_question, side, size, entry_price, expected_fair_value, edge, order_id, success, paper, pnl, timestamp)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        trade.fixtureId,
        trade.tokenId,
        trade.marketQuestion,
        trade.side,
        trade.size,
        trade.currentPrice,
        trade.expectedFairValue,
        trade.edge,
        trade.result.orderId,
        trade.result.success ? 1 : 0,
        trade.result.paper ? 1 : 0,
        trade.edge * trade.size, // estimated P&L
        trade.timestamp
      );
  }

  getSessionPnl(): number {
    const row = this.db
      .prepare('SELECT COALESCE(SUM(pnl), 0) as total FROM trades WHERE success = 1')
      .get() as { total: number } | undefined;
    return row?.total ?? 0;
  }

  getRecentTrades(limit: number = 20): TradeRecord[] {
    return this.db
      .prepare(
        `SELECT * FROM trades ORDER BY timestamp DESC LIMIT ?`
      )
      .all(limit) as TradeRecord[];
  }

  getRecentEvents(limit: number = 20): EventRecord[] {
    return this.db
      .prepare(
        `SELECT * FROM events ORDER BY timestamp DESC LIMIT ?`
      )
      .all(limit) as EventRecord[];
  }

  getTradeStats(): TradeStats {
    const stats = this.db
      .prepare(
        `SELECT
           COUNT(*) as total,
           SUM(CASE WHEN pnl > 0 THEN 1 ELSE 0 END) as wins,
           SUM(CASE WHEN pnl <= 0 THEN 1 ELSE 0 END) as losses,
           COALESCE(SUM(pnl), 0) as total_pnl,
           COALESCE(AVG(pnl), 0) as avg_pnl
         FROM trades WHERE success = 1`
      )
      .get() as any;

    return {
      totalTrades: stats?.total ?? 0,
      wins: stats?.wins ?? 0,
      losses: stats?.losses ?? 0,
      totalPnl: stats?.total_pnl ?? 0,
      avgPnl: stats?.avg_pnl ?? 0,
      winRate:
        stats?.total > 0 ? (stats.wins / stats.total) * 100 : 0,
    };
  }

  close(): void {
    this.db.close();
  }
}

export interface TradeRecord {
  id: number;
  fixture_id: string;
  token_id: string;
  market_question: string;
  side: string;
  size: number;
  entry_price: number;
  expected_fair_value: number;
  edge: number;
  order_id: string;
  success: number;
  paper: number;
  pnl: number;
  timestamp: number;
}

export interface EventRecord {
  id: number;
  fixture_id: string;
  type: string;
  team: string;
  minute: number;
  score_home: number;
  score_away: number;
  confidence: number;
  timestamp: number;
}

export interface TradeStats {
  totalTrades: number;
  wins: number;
  losses: number;
  totalPnl: number;
  avgPnl: number;
  winRate: number;
}
