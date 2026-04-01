import fetch from 'node-fetch';
import { config, isPaperTrading } from '../config';

export interface OrderbookEntry {
  price: number;
  size: number;
}

export interface Orderbook {
  bids: OrderbookEntry[];
  asks: OrderbookEntry[];
  bestBid: number;
  bestAsk: number;
  midpoint: number;
}

export interface MarketInfo {
  conditionId: string;
  questionId: string;
  question: string;
  slug: string;
  active: boolean;
  closed: boolean;
  tokens: { token_id: string; outcome: string }[];
}

export interface OrderResult {
  success: boolean;
  orderId: string;
  filledPrice: number;
  filledSize: number;
  paper: boolean;
}

export class PolymarketClient {
  private baseUrl: string;
  private gammaUrl: string;
  private apiKey: string;
  private connected = false;

  constructor() {
    this.baseUrl = config.polymarketClobUrl;
    this.gammaUrl = config.polymarketGammaUrl;
    this.apiKey = config.polymarketApiKey;
  }

  async connect(): Promise<void> {
    if (config.dryRun) {
      this.connected = true;
      return;
    }

    try {
      const resp = await fetch(`${this.baseUrl}/time`);
      if (resp.ok) {
        this.connected = true;
      }
    } catch {
      // Non-fatal: we can still do paper trading
      this.connected = false;
    }
  }

  isConnected(): boolean {
    return this.connected;
  }

  async searchMarkets(query: string): Promise<MarketInfo[]> {
    if (config.dryRun) {
      return this.mockMarkets(query);
    }

    try {
      const url = `${this.gammaUrl}/events?title=${encodeURIComponent(query)}&active=true&closed=false&limit=10`;
      const resp = await fetch(url);
      if (!resp.ok) return [];

      const data = (await resp.json()) as any[];
      const markets: MarketInfo[] = [];

      for (const event of data) {
        if (!event.markets) continue;
        for (const m of event.markets) {
          markets.push({
            conditionId: m.conditionId ?? '',
            questionId: m.questionId ?? '',
            question: m.question ?? '',
            slug: m.slug ?? '',
            active: m.active ?? false,
            closed: m.closed ?? false,
            tokens: (m.clobTokenIds ?? []).map((id: string, i: number) => ({
              token_id: id,
              outcome: i === 0 ? 'Yes' : 'No',
            })),
          });
        }
      }
      return markets;
    } catch {
      return [];
    }
  }

  async getOrderbook(tokenId: string): Promise<Orderbook> {
    if (config.dryRun) {
      return this.mockOrderbook();
    }

    try {
      const url = `${this.baseUrl}/book?token_id=${tokenId}`;
      const resp = await fetch(url);
      if (!resp.ok) {
        return this.emptyOrderbook();
      }

      const data = (await resp.json()) as any;
      const bids: OrderbookEntry[] = (data.bids ?? []).map((b: any) => ({
        price: parseFloat(b.price),
        size: parseFloat(b.size),
      }));
      const asks: OrderbookEntry[] = (data.asks ?? []).map((a: any) => ({
        price: parseFloat(a.price),
        size: parseFloat(a.size),
      }));

      const bestBid = bids.length > 0 ? bids[0].price : 0;
      const bestAsk = asks.length > 0 ? asks[0].price : 1;

      return {
        bids,
        asks,
        bestBid,
        bestAsk,
        midpoint: (bestBid + bestAsk) / 2,
      };
    } catch {
      return this.emptyOrderbook();
    }
  }

  async placeOrder(
    tokenId: string,
    side: 'BUY' | 'SELL',
    size: number,
    price: number
  ): Promise<OrderResult> {
    if (isPaperTrading()) {
      return {
        success: true,
        orderId: `paper-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        filledPrice: price,
        filledSize: size,
        paper: true,
      };
    }

    // Live trading - requires proper CLOB auth
    try {
      const body = {
        tokenID: tokenId,
        side,
        size: size.toString(),
        price: price.toString(),
        type: 'GTC',
      };

      const resp = await fetch(`${this.baseUrl}/order`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(body),
      });

      if (!resp.ok) {
        const text = await resp.text();
        return {
          success: false,
          orderId: '',
          filledPrice: 0,
          filledSize: 0,
          paper: false,
        };
      }

      const result = (await resp.json()) as any;
      return {
        success: true,
        orderId: result.orderID ?? result.id ?? '',
        filledPrice: price,
        filledSize: size,
        paper: false,
      };
    } catch {
      return {
        success: false,
        orderId: '',
        filledPrice: 0,
        filledSize: 0,
        paper: false,
      };
    }
  }

  private emptyOrderbook(): Orderbook {
    return { bids: [], asks: [], bestBid: 0, bestAsk: 1, midpoint: 0.5 };
  }

  private mockOrderbook(): Orderbook {
    const mid = 0.45 + Math.random() * 0.1;
    return {
      bids: [{ price: mid - 0.02, size: 100 }],
      asks: [{ price: mid + 0.02, size: 100 }],
      bestBid: mid - 0.02,
      bestAsk: mid + 0.02,
      midpoint: mid,
    };
  }

  private mockMarkets(query: string): MarketInfo[] {
    return [
      {
        conditionId: 'mock-cond-1',
        questionId: 'mock-q-1',
        question: `Will the home team win? (${query})`,
        slug: 'mock-home-win',
        active: true,
        closed: false,
        tokens: [
          { token_id: 'mock-token-yes-1', outcome: 'Yes' },
          { token_id: 'mock-token-no-1', outcome: 'No' },
        ],
      },
      {
        conditionId: 'mock-cond-2',
        questionId: 'mock-q-2',
        question: `Will the away team win? (${query})`,
        slug: 'mock-away-win',
        active: true,
        closed: false,
        tokens: [
          { token_id: 'mock-token-yes-2', outcome: 'Yes' },
          { token_id: 'mock-token-no-2', outcome: 'No' },
        ],
      },
    ];
  }
}
