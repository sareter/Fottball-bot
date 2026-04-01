import blessed from 'blessed';
import { FixtureState } from '../sports/types';
import { TradeRecord, TradeStats } from '../db/logger';
import { isPaperTrading } from '../config';

export interface DashboardState {
  fixtures: Map<string, FixtureState>;
  recentTrades: TradeRecord[];
  stats: TradeStats;
  sessionPnl: number;
  bankroll: number;
  apiRequestsRemaining: number;
  halted: boolean;
  lastEvent: string;
  logs: string[];
}

export class Dashboard {
  private screen: blessed.Widgets.Screen;
  private matchesBox: blessed.Widgets.BoxElement;
  private tradesBox: blessed.Widgets.BoxElement;
  private statusBar: blessed.Widgets.BoxElement;
  private logBox: blessed.Widgets.BoxElement;
  private state: DashboardState;

  constructor() {
    this.state = {
      fixtures: new Map(),
      recentTrades: [],
      stats: { totalTrades: 0, wins: 0, losses: 0, totalPnl: 0, avgPnl: 0, winRate: 0 },
      sessionPnl: 0,
      bankroll: 100,
      apiRequestsRemaining: 100,
      halted: false,
      lastEvent: 'None',
      logs: [],
    };

    this.screen = blessed.screen({
      smartCSR: true,
      title: 'Polymarket Sports Arb Bot',
    });

    // Left panel: Live Matches
    this.matchesBox = blessed.box({
      top: 0,
      left: 0,
      width: '50%',
      height: '70%',
      border: { type: 'line' },
      label: ' Live Matches ',
      tags: true,
      scrollable: true,
      style: {
        border: { fg: 'cyan' },
        label: { fg: 'white', bold: true },
      },
    });

    // Right panel: Recent Trades
    this.tradesBox = blessed.box({
      top: 0,
      left: '50%',
      width: '50%',
      height: '70%',
      border: { type: 'line' },
      label: ' Trades & P&L ',
      tags: true,
      scrollable: true,
      style: {
        border: { fg: 'cyan' },
        label: { fg: 'white', bold: true },
      },
    });

    // Log panel
    this.logBox = blessed.box({
      top: '70%',
      left: 0,
      width: '100%',
      height: '20%',
      border: { type: 'line' },
      label: ' Event Log ',
      tags: true,
      scrollable: true,
      alwaysScroll: true,
      style: {
        border: { fg: 'yellow' },
      },
    });

    // Bottom status bar
    this.statusBar = blessed.box({
      bottom: 0,
      left: 0,
      width: '100%',
      height: 3,
      border: { type: 'line' },
      tags: true,
      style: {
        border: { fg: 'green' },
      },
    });

    this.screen.append(this.matchesBox);
    this.screen.append(this.tradesBox);
    this.screen.append(this.logBox);
    this.screen.append(this.statusBar);

    // Quit on Escape, q, or Ctrl-C
    this.screen.key(['escape', 'q', 'C-c'], () => {
      process.exit(0);
    });
  }

  update(partial: Partial<DashboardState>): void {
    Object.assign(this.state, partial);
    this.render();
  }

  addLog(msg: string): void {
    const timestamp = new Date().toLocaleTimeString();
    this.state.logs.push(`[${timestamp}] ${msg}`);
    if (this.state.logs.length > 100) {
      this.state.logs = this.state.logs.slice(-100);
    }
  }

  private render(): void {
    // Matches panel
    let matchContent = '';
    if (this.state.fixtures.size === 0) {
      matchContent = '{gray-fg}No live matches{/gray-fg}\n\nWaiting for live fixtures...';
    } else {
      for (const [, fix] of this.state.fixtures) {
        const scoreColor =
          fix.scoreHome !== fix.scoreAway ? '{yellow-fg}' : '{white-fg}';
        matchContent += `{bold}${fix.homeTeam} vs ${fix.awayTeam}{/bold}\n`;
        matchContent += `  ${scoreColor}${fix.scoreHome} - ${fix.scoreAway}{/} | ${fix.minute}' | ${fix.status}\n`;
        matchContent += `  {gray-fg}${fix.league}{/gray-fg}\n\n`;
      }
    }
    this.matchesBox.setContent(matchContent);

    // Trades panel
    let tradeContent = '';
    const s = this.state.stats;
    const pnlColor = this.state.sessionPnl >= 0 ? '{green-fg}' : '{red-fg}';

    tradeContent += `{bold}Session P&L:{/bold} ${pnlColor}$${this.state.sessionPnl.toFixed(2)}{/}\n`;
    tradeContent += `{bold}Bankroll:{/bold} $${this.state.bankroll.toFixed(2)}\n`;
    tradeContent += `{bold}Trades:{/bold} ${s.totalTrades} | {green-fg}W:${s.wins}{/} {red-fg}L:${s.losses}{/}`;
    tradeContent += ` | Win Rate: ${s.winRate.toFixed(1)}%\n`;
    tradeContent += '─'.repeat(30) + '\n';

    if (this.state.recentTrades.length === 0) {
      tradeContent += '{gray-fg}No trades yet{/gray-fg}';
    } else {
      for (const t of this.state.recentTrades.slice(0, 10)) {
        const tColor = t.pnl >= 0 ? '{green-fg}' : '{red-fg}';
        const paperTag = t.paper ? '{yellow-fg}[PAPER]{/yellow-fg} ' : '';
        const time = new Date(t.timestamp).toLocaleTimeString();
        tradeContent += `${paperTag}${t.side} @ ${t.entry_price.toFixed(3)}`;
        tradeContent += ` → FV ${t.expected_fair_value.toFixed(3)}`;
        tradeContent += ` ${tColor}$${t.pnl.toFixed(2)}{/} ${time}\n`;
        tradeContent += `  {gray-fg}${t.market_question.substring(0, 40)}{/gray-fg}\n`;
      }
    }
    this.tradesBox.setContent(tradeContent);

    // Log panel
    const logContent = this.state.logs.slice(-15).join('\n');
    this.logBox.setContent(logContent);

    // Status bar
    const mode = isPaperTrading()
      ? '{yellow-fg}PAPER{/yellow-fg}'
      : '{red-fg}LIVE{/red-fg}';
    const haltedStr = this.state.halted
      ? ' {red-fg}[HALTED - STOP LOSS]{/red-fg}'
      : '';
    const apiStr = `API: ${this.state.apiRequestsRemaining} req left`;

    this.statusBar.setContent(
      ` Mode: ${mode}${haltedStr} | ${apiStr} | Last: ${this.state.lastEvent} | {gray-fg}Press q to quit{/gray-fg}`
    );

    this.screen.render();
  }

  destroy(): void {
    this.screen.destroy();
  }
}
