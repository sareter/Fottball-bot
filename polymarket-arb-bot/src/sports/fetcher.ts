import { EventEmitter } from 'events';
import fetch from 'node-fetch';
import { config } from '../config';
import { ApiFixture, FixtureState, GameEvent } from './types';
import { detectEvents } from './parser';

export interface FetcherEvents {
  gameEvent: (event: GameEvent) => void;
  stateUpdate: (fixtures: Map<string, FixtureState>) => void;
  error: (err: Error) => void;
  rateLimitWarning: (remaining: number) => void;
}

export class SportsFetcher extends EventEmitter {
  private fixtures = new Map<string, FixtureState>();
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private requestsToday = 0;
  private readonly maxRequestsPerDay = 100; // free tier limit

  get liveFixtures(): Map<string, FixtureState> {
    return this.fixtures;
  }

  get requestsMade(): number {
    return this.requestsToday;
  }

  get requestsRemaining(): number {
    return Math.max(0, this.maxRequestsPerDay - this.requestsToday);
  }

  start(): void {
    if (this.pollTimer) return;
    this.poll(); // immediate first poll
    this.pollTimer = setInterval(() => this.poll(), config.pollIntervalMs);
  }

  stop(): void {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async poll(): Promise<void> {
    if (config.dryRun) {
      this.emitDryRunData();
      return;
    }

    if (this.requestsToday >= this.maxRequestsPerDay) {
      this.emit('rateLimitWarning', 0);
      return;
    }

    try {
      const response = await fetch(
        `https://${config.rapidApiHost}/v3/fixtures?live=all`,
        {
          headers: {
            'X-RapidAPI-Key': config.rapidApiKey,
            'X-RapidAPI-Host': config.rapidApiHost,
          },
        }
      );

      this.requestsToday++;

      if (!response.ok) {
        throw new Error(`API-Football returned ${response.status}`);
      }

      const data = (await response.json()) as { response: ApiFixture[] };
      this.processFixtures(data.response);

      if (this.requestsRemaining <= 10) {
        this.emit('rateLimitWarning', this.requestsRemaining);
      }
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
    }
  }

  private processFixtures(apiFixtures: ApiFixture[]): void {
    for (const af of apiFixtures) {
      const id = String(af.fixture.id);
      const prev = this.fixtures.get(id);

      const curr: FixtureState = {
        fixtureId: id,
        homeTeam: af.teams.home.name,
        awayTeam: af.teams.away.name,
        league: af.league.name,
        scoreHome: af.goals.home ?? 0,
        scoreAway: af.goals.away ?? 0,
        minute: af.fixture.status.elapsed ?? 0,
        status: af.fixture.status.short,
        events: af.events ?? [],
        lastUpdated: Date.now(),
      };

      const gameEvents = detectEvents(prev, curr);
      for (const evt of gameEvents) {
        this.emit('gameEvent', evt);
      }

      this.fixtures.set(id, curr);
    }

    // Remove finished matches after a delay
    for (const [id, fix] of this.fixtures) {
      if (fix.status === 'FT' && Date.now() - fix.lastUpdated > 60_000) {
        this.fixtures.delete(id);
      }
    }

    this.emit('stateUpdate', this.fixtures);
  }

  /** Generate synthetic data for --dry-run mode */
  private dryRunMinute = 0;
  private dryRunScore = { home: 0, away: 0 };

  private emitDryRunData(): void {
    this.dryRunMinute += 2;
    const id = 'dry-run-1';
    const prev = this.fixtures.get(id);

    // Simulate a goal at minute 30 and 60
    if (this.dryRunMinute === 30) {
      this.dryRunScore.home++;
    }
    if (this.dryRunMinute === 60) {
      this.dryRunScore.away++;
    }

    const status = this.dryRunMinute >= 90 ? 'FT' : '1H';

    const curr: FixtureState = {
      fixtureId: id,
      homeTeam: 'FC Dry Run',
      awayTeam: 'Test United',
      league: 'Simulation League',
      scoreHome: this.dryRunScore.home,
      scoreAway: this.dryRunScore.away,
      minute: Math.min(this.dryRunMinute, 90),
      status,
      events: [],
      lastUpdated: Date.now(),
    };

    const gameEvents = detectEvents(prev, curr);
    for (const evt of gameEvents) {
      this.emit('gameEvent', evt);
    }

    this.fixtures.set(id, curr);
    this.emit('stateUpdate', this.fixtures);

    if (this.dryRunMinute >= 94) {
      this.dryRunMinute = 0;
      this.dryRunScore = { home: 0, away: 0 };
      this.fixtures.delete(id);
    }
  }
}
