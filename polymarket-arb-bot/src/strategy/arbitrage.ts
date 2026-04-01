import { GameEvent } from '../sports/types';
import { FixtureState } from '../sports/types';
import { MatchMarkets } from '../polymarket/markets';
import { TradeRequest } from '../polymarket/trader';
import { config } from '../config';

/**
 * Core arbitrage strategy: given a game event and current market state,
 * decide whether to trade and what to trade.
 */
export function evaluateEvent(
  event: GameEvent,
  fixture: FixtureState,
  markets: MatchMarkets,
  currentPrices: { homeWinYes: number; awayWinYes: number }
): TradeRequest[] {
  const trades: TradeRequest[] = [];

  // Don't trade in last 5 minutes
  if (fixture.minute >= 90 - config.noTradeLastMinutes) return trades;

  // Don't trade on low confidence events
  if (event.confidence < 0.7) return trades;

  // Don't trade on non-actionable events
  if (event.type === 'KICKOFF' || event.type === 'FULLTIME') return trades;

  const newFairValues = estimateWinProbabilities(
    event.newScore.home,
    event.newScore.away,
    fixture.minute
  );

  // Evaluate home win market
  if (markets.homeWin && markets.homeWin.tokens.length > 0) {
    const homeYesToken = markets.homeWin.tokens[0];
    const currentHomePrice = currentPrices.homeWinYes;
    const fairHome = newFairValues.homeWin;
    const edgeHome = fairHome - currentHomePrice;

    if (edgeHome > config.minEdgeThreshold) {
      trades.push({
        fixtureId: event.fixtureId,
        tokenId: homeYesToken.token_id,
        marketQuestion: markets.homeWin.question,
        side: 'BUY',
        currentPrice: currentHomePrice,
        expectedFairValue: fairHome,
        edge: edgeHome,
      });
    } else if (edgeHome < -config.minEdgeThreshold) {
      // Sell / buy No
      if (markets.homeWin.tokens.length > 1) {
        const homeNoToken = markets.homeWin.tokens[1];
        trades.push({
          fixtureId: event.fixtureId,
          tokenId: homeNoToken.token_id,
          marketQuestion: markets.homeWin.question + ' (No)',
          side: 'BUY',
          currentPrice: 1 - currentHomePrice,
          expectedFairValue: 1 - fairHome,
          edge: -edgeHome,
        });
      }
    }
  }

  // Evaluate away win market
  if (markets.awayWin && markets.awayWin.tokens.length > 0) {
    const awayYesToken = markets.awayWin.tokens[0];
    const currentAwayPrice = currentPrices.awayWinYes;
    const fairAway = newFairValues.awayWin;
    const edgeAway = fairAway - currentAwayPrice;

    if (edgeAway > config.minEdgeThreshold) {
      trades.push({
        fixtureId: event.fixtureId,
        tokenId: awayYesToken.token_id,
        marketQuestion: markets.awayWin.question,
        side: 'BUY',
        currentPrice: currentAwayPrice,
        expectedFairValue: fairAway,
        edge: edgeAway,
      });
    }
  }

  return trades;
}

/**
 * Simple win probability model based on current score and minutes remaining.
 * Inspired by Dixon-Coles / Poisson approach but simplified.
 *
 * Key insight: the probability of a team winning depends heavily on
 * the goal difference and time remaining.
 */
export function estimateWinProbabilities(
  homeGoals: number,
  awayGoals: number,
  minute: number
): { homeWin: number; awayWin: number; draw: number } {
  const totalMinutes = 90;
  const elapsed = Math.min(minute, totalMinutes);
  const remaining = totalMinutes - elapsed;
  const fractionRemaining = remaining / totalMinutes;

  const diff = homeGoals - awayGoals;

  // Base expected goals per minute (average ~2.7 goals per match)
  const goalsPerMinute = 2.7 / 90;
  const homeAdvantage = 1.15; // home teams score ~15% more

  const expectedHomeGoalsRemaining =
    goalsPerMinute * remaining * homeAdvantage * 0.5;
  const expectedAwayGoalsRemaining =
    goalsPerMinute * remaining * (1 / homeAdvantage) * 0.5;

  // Simplified win probability using Skellam distribution approximation
  // P(home wins) ≈ based on current lead and expected remaining goals
  if (remaining <= 0) {
    // Match is over
    if (diff > 0) return { homeWin: 1, awayWin: 0, draw: 0 };
    if (diff < 0) return { homeWin: 0, awayWin: 1, draw: 0 };
    return { homeWin: 0, awayWin: 0, draw: 1 };
  }

  // Use a lookup + interpolation approach
  const lambda = expectedHomeGoalsRemaining + expectedAwayGoalsRemaining;

  let homeWin: number;
  let draw: number;
  let awayWin: number;

  if (diff === 0) {
    // Tied: slight home advantage
    const baseHomeWin = 0.35 + 0.05 * fractionRemaining;
    const baseDraw = 0.30 + 0.15 * (1 - fractionRemaining);
    homeWin = baseHomeWin;
    draw = baseDraw;
    awayWin = 1 - homeWin - draw;
  } else if (diff > 0) {
    // Home leading
    const leadFactor = Math.min(diff * 0.2, 0.4);
    const timeFactor = 1 - fractionRemaining; // more time passed = more secure lead
    homeWin = 0.5 + leadFactor + timeFactor * leadFactor;
    homeWin = Math.min(homeWin, 0.98);
    draw = Math.max(0.02, (1 - homeWin) * 0.4);
    awayWin = 1 - homeWin - draw;
  } else {
    // Away leading
    const leadFactor = Math.min(-diff * 0.2, 0.4);
    const timeFactor = 1 - fractionRemaining;
    awayWin = 0.5 + leadFactor + timeFactor * leadFactor;
    awayWin = Math.min(awayWin, 0.98);
    draw = Math.max(0.02, (1 - awayWin) * 0.4);
    homeWin = 1 - awayWin - draw;
  }

  // Ensure probabilities sum to 1 and are valid
  homeWin = Math.max(0.01, Math.min(0.99, homeWin));
  awayWin = Math.max(0.01, Math.min(0.99, awayWin));
  draw = 1 - homeWin - awayWin;
  draw = Math.max(0.01, draw);

  // Renormalize
  const total = homeWin + awayWin + draw;
  return {
    homeWin: homeWin / total,
    awayWin: awayWin / total,
    draw: draw / total,
  };
}
