// Indicateurs techniques purs (sans dépendance au chart) — testés dans indicators.test.ts
export interface Candle {
  time: number; // secondes UNIX (UTC)
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface Point {
  time: number;
  value: number;
}

/** Moyenne mobile simple. */
export function sma(values: Point[], period: number): Point[] {
  const out: Point[] = [];
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i].value;
    if (i >= period) sum -= values[i - period].value;
    if (i >= period - 1) out.push({ time: values[i].time, value: sum / period });
  }
  return out;
}

/** Moyenne mobile exponentielle, amorcée par la SMA des `period` premières valeurs. */
export function ema(values: Point[], period: number): Point[] {
  if (values.length < period) return [];
  const k = 2 / (period + 1);
  let prev = values.slice(0, period).reduce((s, p) => s + p.value, 0) / period;
  const out: Point[] = [{ time: values[period - 1].time, value: prev }];
  for (let i = period; i < values.length; i++) {
    prev = values[i].value * k + prev * (1 - k);
    out.push({ time: values[i].time, value: prev });
  }
  return out;
}

/** Bandes de Bollinger (écart-type de population, comme la plupart des plateformes). */
export function bollinger(values: Point[], period = 20, mult = 2) {
  const upper: Point[] = [];
  const middle: Point[] = [];
  const lower: Point[] = [];
  for (let i = period - 1; i < values.length; i++) {
    const win = values.slice(i - period + 1, i + 1);
    const mean = win.reduce((s, p) => s + p.value, 0) / period;
    const sd = Math.sqrt(win.reduce((s, p) => s + (p.value - mean) ** 2, 0) / period);
    const t = values[i].time;
    middle.push({ time: t, value: mean });
    upper.push({ time: t, value: mean + mult * sd });
    lower.push({ time: t, value: mean - mult * sd });
  }
  return { upper, middle, lower };
}

/** RSI de Wilder (lissage RMA). */
export function rsi(values: Point[], period = 14): Point[] {
  if (values.length <= period) return [];
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const d = values[i].value - values[i - 1].value;
    if (d >= 0) gain += d;
    else loss -= d;
  }
  gain /= period;
  loss /= period;
  const val = () => (loss === 0 ? 100 : 100 - 100 / (1 + gain / loss));
  const out: Point[] = [{ time: values[period].time, value: val() }];
  for (let i = period + 1; i < values.length; i++) {
    const d = values[i].value - values[i - 1].value;
    gain = (gain * (period - 1) + Math.max(d, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-d, 0)) / period;
    out.push({ time: values[i].time, value: val() });
  }
  return out;
}

/** MACD (12, 26, 9 par défaut). */
export function macd(values: Point[], fast = 12, slow = 26, signal = 9) {
  const f = new Map(ema(values, fast).map((p) => [p.time, p.value]));
  const line: Point[] = ema(values, slow)
    .filter((p) => f.has(p.time))
    .map((p) => ({ time: p.time, value: f.get(p.time)! - p.value }));
  const sig = ema(line, signal);
  const s = new Map(sig.map((p) => [p.time, p.value]));
  const hist = line.filter((p) => s.has(p.time)).map((p) => ({ time: p.time, value: p.value - s.get(p.time)! }));
  return { line, signal: sig, hist };
}

export const closes = (c: Candle[]): Point[] => c.map((x) => ({ time: x.time, value: x.close }));
