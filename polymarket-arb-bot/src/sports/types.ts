export type EventType = 'GOAL' | 'RED_CARD' | 'PENALTY' | 'KICKOFF' | 'FULLTIME';

export interface GameEvent {
  fixtureId: string;
  type: EventType;
  team: 'home' | 'away';
  minute: number;
  newScore: { home: number; away: number };
  timestamp: number;
  confidence: number; // 0–1
}

export interface FixtureState {
  fixtureId: string;
  homeTeam: string;
  awayTeam: string;
  league: string;
  scoreHome: number;
  scoreAway: number;
  minute: number;
  status: string; // '1H', '2H', 'HT', 'FT', etc.
  events: ApiEvent[];
  lastUpdated: number;
}

export interface ApiEvent {
  time: { elapsed: number; extra: number | null };
  team: { id: number; name: string };
  player: { id: number; name: string };
  assist: { id: number | null; name: string | null };
  type: string; // 'Goal', 'Card', 'subst', 'Var'
  detail: string; // 'Normal Goal', 'Red Card', 'Yellow Card', 'Penalty'
  comments: string | null;
}

export interface ApiFixture {
  fixture: {
    id: number;
    status: { short: string; elapsed: number | null };
  };
  league: { name: string };
  teams: {
    home: { id: number; name: string };
    away: { id: number; name: string };
  };
  goals: { home: number | null; away: number | null };
  events: ApiEvent[];
}
