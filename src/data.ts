// Données de marché : API publique Binance "market data only" (sans clé),
// avec repli sur des données de démonstration si le réseau est indisponible.
// Doc : https://developers.binance.com/docs/binance-spot-api-docs/faqs/market_data_only
import type { Candle } from './indicators';

const REST = 'https://data-api.binance.vision/api/v3';
const WS = 'wss://data-stream.binance.vision/ws';

export const INTERVALS = ['1m', '5m', '15m', '1h', '4h', '1d', '1w'] as const;
export type Interval = (typeof INTERVALS)[number];

const SECONDS: Record<Interval, number> = {
  '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400, '1w': 604800,
};

export interface Ticker {
  symbol: string;
  last: number;
  changePct: number;
}

type RawKline = [number, string, string, string, string, string, ...unknown[]];

const parseKline = (k: RawKline): Candle => ({
  time: Math.floor(k[0] / 1000),
  open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5],
});

export async function fetchCandles(symbol: string, interval: Interval, limit = 1000): Promise<{ candles: Candle[]; demo: boolean }> {
  try {
    const r = await fetch(`${REST}/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return { candles: ((await r.json()) as RawKline[]).map(parseKline), demo: false };
  } catch (e) {
    console.warn('Binance indisponible, données démo :', e);
    return { candles: demoCandles(symbol, interval, limit), demo: true };
  }
}

export async function fetchTickers(symbols: string[]): Promise<Ticker[]> {
  try {
    const r = await fetch(`${REST}/ticker/24hr?symbols=${encodeURIComponent(JSON.stringify(symbols))}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const json = (await r.json()) as { symbol: string; lastPrice: string; priceChangePercent: string }[];
    return json.map((t) => ({ symbol: t.symbol, last: +t.lastPrice, changePct: +t.priceChangePercent }));
  } catch {
    return symbols.map((s) => {
      const c = demoCandles(s, '1h', 1000);
      const last = c[c.length - 1].close;
      const ref = c[c.length - 25].close;
      return { symbol: s, last, changePct: ((last - ref) / ref) * 100 };
    });
  }
}

/** Flux temps réel des bougies. Retourne une fonction de fermeture. */
export function streamCandles(symbol: string, interval: Interval, onCandle: (c: Candle) => void): () => void {
  let ws: WebSocket | null = null;
  let closed = false;
  let retry = 1000;
  const open = () => {
    ws = new WebSocket(`${WS}/${symbol.toLowerCase()}@kline_${interval}`);
    ws.onopen = () => (retry = 1000);
    ws.onmessage = (ev) => {
      const k = JSON.parse(ev.data).k;
      onCandle({ time: Math.floor(k.t / 1000), open: +k.o, high: +k.h, low: +k.l, close: +k.c, volume: +k.v });
    };
    ws.onclose = () => {
      if (!closed) setTimeout(open, (retry = Math.min(retry * 2, 30000)));
    };
  };
  open();
  return () => {
    closed = true;
    ws?.close();
  };
}

/** Marche aléatoire déterministe (graine = symbole) pour le mode hors-ligne. */
export function demoCandles(symbol: string, interval: Interval, n: number): Candle[] {
  let seed = [...symbol].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const step = SECONDS[interval];
  const end = Math.floor(Date.now() / 1000 / step) * step;
  let price = 50 + rand() * 1000;
  const out: Candle[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const open = price;
    const close = open * (1 + (rand() - 0.49) * 0.03);
    const high = Math.max(open, close) * (1 + rand() * 0.01);
    const low = Math.min(open, close) * (1 - rand() * 0.01);
    out.push({ time: end - i * step, open, high, low, close, volume: 100 + rand() * 1000 });
    price = close;
  }
  return out;
}
