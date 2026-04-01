import { PolymarketClient, MarketInfo } from './client';
import { FixtureState } from '../sports/types';

export interface MatchMarkets {
  fixtureId: string;
  homeWin: MarketInfo | null;
  awayWin: MarketInfo | null;
  allMarkets: MarketInfo[];
  lastSearched: number;
}

export class MarketFinder {
  private cache = new Map<string, MatchMarkets>();
  private readonly cacheTtlMs = 5 * 60 * 1000; // 5 minutes

  constructor(private client: PolymarketClient) {}

  async findMarketsForFixture(fixture: FixtureState): Promise<MatchMarkets> {
    const cached = this.cache.get(fixture.fixtureId);
    if (cached && Date.now() - cached.lastSearched < this.cacheTtlMs) {
      return cached;
    }

    // Search with various query strategies
    const queries = this.buildSearchQueries(fixture);
    let allMarkets: MarketInfo[] = [];

    for (const query of queries) {
      const results = await this.client.searchMarkets(query);
      allMarkets.push(...results);
      if (allMarkets.length > 0) break; // Found some, stop searching
    }

    // Deduplicate by conditionId
    const seen = new Set<string>();
    allMarkets = allMarkets.filter((m) => {
      if (seen.has(m.conditionId)) return false;
      seen.add(m.conditionId);
      return true;
    });

    // Classify markets
    const homeWin = this.findTeamWinMarket(allMarkets, fixture.homeTeam);
    const awayWin = this.findTeamWinMarket(allMarkets, fixture.awayTeam);

    const result: MatchMarkets = {
      fixtureId: fixture.fixtureId,
      homeWin,
      awayWin,
      allMarkets,
      lastSearched: Date.now(),
    };

    this.cache.set(fixture.fixtureId, result);
    return result;
  }

  private buildSearchQueries(fixture: FixtureState): string[] {
    const { homeTeam, awayTeam } = fixture;
    return [
      `${homeTeam} vs ${awayTeam}`,
      `${homeTeam} ${awayTeam}`,
      `${shortName(homeTeam)} ${shortName(awayTeam)}`,
      `${homeTeam} win`,
    ];
  }

  private findTeamWinMarket(
    markets: MarketInfo[],
    teamName: string
  ): MarketInfo | null {
    const lower = teamName.toLowerCase();
    const short = shortName(teamName).toLowerCase();

    return (
      markets.find((m) => {
        const q = m.question.toLowerCase();
        return (
          (q.includes(lower) || q.includes(short)) &&
          (q.includes('win') || q.includes('advance') || q.includes('beat'))
        );
      }) ?? null
    );
  }

  getCachedMarkets(fixtureId: string): MatchMarkets | undefined {
    return this.cache.get(fixtureId);
  }
}

/** Extract short team name: "Manchester United" → "Man United", or just last word */
function shortName(name: string): string {
  const parts = name.split(' ');
  if (parts.length <= 1) return name;
  // Common abbreviations
  const abbrevs: Record<string, string> = {
    Manchester: 'Man',
    Internacional: 'Inter',
    Internazionale: 'Inter',
    'Atletico Madrid': 'Atletico',
  };
  for (const [full, abbr] of Object.entries(abbrevs)) {
    if (name.includes(full)) return name.replace(full, abbr);
  }
  return parts[parts.length - 1]; // last word
}
