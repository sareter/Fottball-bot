import { FixtureState, GameEvent, EventType, ApiEvent } from './types';

/**
 * Compare new fixture state to previous state and detect significant events.
 */
export function detectEvents(
  prev: FixtureState | undefined,
  curr: FixtureState
): GameEvent[] {
  const events: GameEvent[] = [];
  const now = Date.now();

  // Match just started
  if (!prev && (curr.status === '1H' || curr.status === 'LIVE')) {
    events.push({
      fixtureId: curr.fixtureId,
      type: 'KICKOFF',
      team: 'home',
      minute: curr.minute,
      newScore: { home: curr.scoreHome, away: curr.scoreAway },
      timestamp: now,
      confidence: 0.95,
    });
    return events;
  }

  if (!prev) return events;

  // Match ended
  if (prev.status !== 'FT' && curr.status === 'FT') {
    events.push({
      fixtureId: curr.fixtureId,
      type: 'FULLTIME',
      team: 'home',
      minute: curr.minute,
      newScore: { home: curr.scoreHome, away: curr.scoreAway },
      timestamp: now,
      confidence: 1.0,
    });
    return events;
  }

  // Detect score changes (goals)
  if (curr.scoreHome > prev.scoreHome) {
    const goalCount = curr.scoreHome - prev.scoreHome;
    for (let i = 0; i < goalCount; i++) {
      events.push({
        fixtureId: curr.fixtureId,
        type: 'GOAL',
        team: 'home',
        minute: curr.minute,
        newScore: { home: curr.scoreHome, away: curr.scoreAway },
        timestamp: now,
        confidence: computeGoalConfidence(prev, curr),
      });
    }
  }

  if (curr.scoreAway > prev.scoreAway) {
    const goalCount = curr.scoreAway - prev.scoreAway;
    for (let i = 0; i < goalCount; i++) {
      events.push({
        fixtureId: curr.fixtureId,
        type: 'GOAL',
        team: 'away',
        minute: curr.minute,
        newScore: { home: curr.scoreHome, away: curr.scoreAway },
        timestamp: now,
        confidence: computeGoalConfidence(prev, curr),
      });
    }
  }

  // Detect new events from API events array
  const newApiEvents = findNewApiEvents(prev.events, curr.events);
  for (const apiEvt of newApiEvents) {
    const parsed = parseApiEvent(apiEvt, curr);
    if (parsed && !isDuplicateOf(parsed, events)) {
      events.push(parsed);
    }
  }

  return events;
}

function computeGoalConfidence(prev: FixtureState, curr: FixtureState): number {
  // If score changed by exactly 1, high confidence
  const totalChange =
    Math.abs(curr.scoreHome - prev.scoreHome) +
    Math.abs(curr.scoreAway - prev.scoreAway);
  if (totalChange === 1) return 0.95;
  if (totalChange === 2) return 0.8;
  // Multiple goals at once is suspicious (possible data correction)
  return 0.5;
}

function findNewApiEvents(prevEvents: ApiEvent[], currEvents: ApiEvent[]): ApiEvent[] {
  if (currEvents.length <= prevEvents.length) return [];
  return currEvents.slice(prevEvents.length);
}

function parseApiEvent(apiEvt: ApiEvent, fixture: FixtureState): GameEvent | null {
  const now = Date.now();
  const team: 'home' | 'away' =
    apiEvt.team.name === fixture.homeTeam ? 'home' : 'away';

  let type: EventType | null = null;
  let confidence = 0.9;

  if (apiEvt.type === 'Card' && apiEvt.detail === 'Red Card') {
    type = 'RED_CARD';
    confidence = 0.9;
  } else if (
    apiEvt.type === 'Goal' &&
    apiEvt.detail === 'Penalty'
  ) {
    type = 'PENALTY';
    confidence = 0.85;
  }
  // Goals are already captured via score changes, skip here to avoid duplicates

  if (!type) return null;

  return {
    fixtureId: fixture.fixtureId,
    type,
    team,
    minute: apiEvt.time.elapsed,
    newScore: { home: fixture.scoreHome, away: fixture.scoreAway },
    timestamp: now,
    confidence,
  };
}

function isDuplicateOf(event: GameEvent, existing: GameEvent[]): boolean {
  return existing.some(
    (e) =>
      e.fixtureId === event.fixtureId &&
      e.type === event.type &&
      e.team === event.team &&
      Math.abs(e.minute - event.minute) < 2
  );
}
