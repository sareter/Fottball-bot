import { config, applyCliFlags, isPaperTrading } from './config';
import { SportsFetcher } from './sports/fetcher';
import { PolymarketClient } from './polymarket/client';
import { MarketFinder } from './polymarket/markets';
import { Trader } from './polymarket/trader';
import { evaluateEvent } from './strategy/arbitrage';
import { DbLogger } from './db/logger';
import { Dashboard } from './dashboard/ui';
import { GameEvent, FixtureState } from './sports/types';

async function main(): Promise<void> {
  // Parse CLI flags
  applyCliFlags(process.argv.slice(2));

  // Initialize components
  const db = new DbLogger();
  const fetcher = new SportsFetcher();
  const polyClient = new PolymarketClient();
  const marketFinder = new MarketFinder(polyClient);
  const trader = new Trader(100);
  const dashboard = new Dashboard();

  // Load previous session stats
  const prevStats = db.getTradeStats();
  const prevTrades = db.getRecentTrades(20);

  dashboard.update({
    stats: prevStats,
    recentTrades: prevTrades,
    sessionPnl: trader.getSessionPnl(),
    bankroll: trader.getBankroll(),
  });

  dashboard.addLog(
    `Bot started in ${isPaperTrading() ? 'PAPER' : 'LIVE'} mode${config.dryRun ? ' (DRY RUN)' : ''}`
  );

  // Connect to Polymarket
  if (!config.dryRun) {
    await polyClient.connect();
    dashboard.addLog(
      polyClient.isConnected()
        ? 'Connected to Polymarket CLOB'
        : 'Polymarket connection failed - paper trading only'
    );
  } else {
    await polyClient.connect();
    dashboard.addLog('Dry run mode: using simulated data');
  }

  // Handle game events
  fetcher.on('gameEvent', async (event: GameEvent) => {
    dashboard.addLog(
      `Event: ${event.type} | ${event.team} team | min ${event.minute} | ${event.newScore.home}-${event.newScore.away}`
    );
    dashboard.update({ lastEvent: `${event.type} (${event.team})` });

    // Log to DB
    db.logEvent(event);

    // Skip non-tradeable events
    if (event.type === 'KICKOFF' || event.type === 'FULLTIME') return;
    if (trader.isHalted()) {
      dashboard.addLog('Trading halted (stop-loss reached)');
      return;
    }

    // Find fixture state
    const fixture = fetcher.liveFixtures.get(event.fixtureId);
    if (!fixture) return;

    // Find matching markets
    const markets = await marketFinder.findMarketsForFixture(fixture);
    if (markets.allMarkets.length === 0) {
      dashboard.addLog(`No Polymarket markets found for ${fixture.homeTeam} vs ${fixture.awayTeam}`);
      return;
    }

    // Get current prices
    let homeWinYes = 0.5;
    let awayWinYes = 0.5;

    if (markets.homeWin && markets.homeWin.tokens.length > 0) {
      const book = await polyClient.getOrderbook(markets.homeWin.tokens[0].token_id);
      homeWinYes = book.midpoint;
    }
    if (markets.awayWin && markets.awayWin.tokens.length > 0) {
      const book = await polyClient.getOrderbook(markets.awayWin.tokens[0].token_id);
      awayWinYes = book.midpoint;
    }

    // Evaluate strategy
    const tradeRequests = evaluateEvent(event, fixture, markets, {
      homeWinYes,
      awayWinYes,
    });

    if (tradeRequests.length === 0) {
      dashboard.addLog('No edge found for this event');
      return;
    }

    // Execute trades
    for (const req of tradeRequests) {
      dashboard.addLog(
        `Trade signal: ${req.side} ${req.marketQuestion.substring(0, 30)}... | edge: ${(req.edge * 100).toFixed(1)}%`
      );

      const execution = await trader.executeTrade(polyClient, req);
      if (execution) {
        db.logTrade(execution);
        const paperTag = execution.result.paper ? '[PAPER] ' : '';
        dashboard.addLog(
          `${paperTag}Executed: ${execution.side} $${execution.size.toFixed(2)} @ ${execution.currentPrice.toFixed(3)}`
        );
      }
    }

    // Update dashboard
    dashboard.update({
      recentTrades: db.getRecentTrades(20),
      stats: db.getTradeStats(),
      sessionPnl: trader.getSessionPnl(),
      bankroll: trader.getBankroll(),
      halted: trader.isHalted(),
    });
  });

  // Handle state updates
  fetcher.on('stateUpdate', (fixtures: Map<string, FixtureState>) => {
    dashboard.update({
      fixtures,
      apiRequestsRemaining: fetcher.requestsRemaining,
    });
  });

  // Handle errors
  fetcher.on('error', (err: Error) => {
    dashboard.addLog(`Error: ${err.message}`);
  });

  fetcher.on('rateLimitWarning', (remaining: number) => {
    dashboard.addLog(`Rate limit warning: ${remaining} requests remaining today`);
  });

  // Start polling
  fetcher.start();
  dashboard.addLog('Sports data polling started');

  // Graceful shutdown
  const shutdown = (): void => {
    dashboard.addLog('Shutting down...');
    fetcher.stop();
    db.close();
    dashboard.destroy();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
