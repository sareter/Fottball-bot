import { PolymarketClient, OrderResult } from './client';
import { config, isPaperTrading } from '../config';

export interface TradeRequest {
  fixtureId: string;
  tokenId: string;
  marketQuestion: string;
  side: 'BUY' | 'SELL';
  currentPrice: number;
  expectedFairValue: number;
  edge: number;
}

export interface TradeExecution extends TradeRequest {
  size: number;
  result: OrderResult;
  timestamp: number;
}

export class Trader {
  private bankroll: number;
  private sessionPnl = 0;
  private lastTradeTime = new Map<string, number>(); // tokenId → timestamp
  private halted = false;

  constructor(initialBankroll: number = 100) {
    this.bankroll = initialBankroll;
  }

  isHalted(): boolean {
    return this.halted;
  }

  getSessionPnl(): number {
    return this.sessionPnl;
  }

  getBankroll(): number {
    return this.bankroll;
  }

  async executeTrade(
    client: PolymarketClient,
    request: TradeRequest
  ): Promise<TradeExecution | null> {
    // Safety: stop-loss check
    if (this.sessionPnl <= -config.sessionStopLossUsdc) {
      this.halted = true;
      return null;
    }

    if (this.halted) return null;

    // Cooldown check
    const lastTrade = this.lastTradeTime.get(request.tokenId);
    if (lastTrade && Date.now() - lastTrade < config.tradeCooldownMs) {
      return null;
    }

    // Edge check
    if (Math.abs(request.edge) < config.minEdgeThreshold) {
      return null;
    }

    // Verify orderbook is still favorable
    const book = await client.getOrderbook(request.tokenId);
    const currentPrice =
      request.side === 'BUY' ? book.bestAsk : book.bestBid;
    if (currentPrice <= 0 || currentPrice >= 1) return null;

    // Recompute edge with latest price
    const liveEdge =
      request.side === 'BUY'
        ? request.expectedFairValue - currentPrice
        : currentPrice - request.expectedFairValue;

    if (liveEdge < config.minEdgeThreshold) return null;

    // Kelly criterion sizing
    const size = this.kellySize(liveEdge, currentPrice, request.side);
    if (size < config.minTradeUsdc) return null;

    // Execute
    const result = await client.placeOrder(
      request.tokenId,
      request.side,
      size,
      currentPrice
    );

    this.lastTradeTime.set(request.tokenId, Date.now());

    const execution: TradeExecution = {
      ...request,
      currentPrice,
      edge: liveEdge,
      size,
      result,
      timestamp: Date.now(),
    };

    // Update simulated P&L for paper trades
    if (result.success && isPaperTrading()) {
      // Estimate P&L: if our fair value estimate is correct, expected profit = edge * size
      const estimatedPnl = liveEdge * size;
      this.sessionPnl += estimatedPnl;
      this.bankroll += estimatedPnl;
    }

    return execution;
  }

  /** Kelly Criterion: f* = (bp - q) / b, capped at maxBankrollFraction */
  private kellySize(
    edge: number,
    price: number,
    side: 'BUY' | 'SELL'
  ): number {
    // For binary markets: odds = (1/price - 1) for buying yes
    const p = price + edge; // our estimated true probability
    const q = 1 - p;
    const b = (1 - price) / price; // potential profit per unit risked

    if (b <= 0 || p <= 0 || p >= 1) return 0;

    const kellyFraction = (b * p - q) / b;
    if (kellyFraction <= 0) return 0;

    // Cap at max bankroll fraction
    const cappedFraction = Math.min(kellyFraction, config.maxBankrollFraction);
    const size = cappedFraction * this.bankroll;

    // Clamp to max trade size
    return Math.min(size, config.maxTradeSizeUsdc);
  }

  recordOutcome(pnl: number): void {
    this.sessionPnl += pnl;
    this.bankroll += pnl;

    if (this.sessionPnl <= -config.sessionStopLossUsdc) {
      this.halted = true;
    }
  }
}
