import { describe, expect, it } from 'vitest';
import { bollinger, ema, macd, rsi, sma, type Point } from './indicators';

const pts = (arr: number[]): Point[] => arr.map((value, i) => ({ time: i, value }));

describe('indicators', () => {
  it('sma', () => {
    expect(sma(pts([1, 2, 3, 4, 5]), 3).map((p) => p.value)).toEqual([2, 3, 4]);
  });

  it('ema amorcée par la SMA', () => {
    const r = ema(pts([1, 2, 3, 4]), 3);
    expect(r[0].value).toBe(2);
    expect(r[1].value).toBeCloseTo(4 * 0.5 + 2 * 0.5);
  });

  it('bollinger : bandes symétriques et nulles sur série constante', () => {
    const b = bollinger(pts([5, 5, 5, 5]), 2, 2);
    expect(b.upper.every((p) => p.value === 5)).toBe(true);
    expect(b.lower.every((p) => p.value === 5)).toBe(true);
  });

  it('rsi = 100 sur série strictement croissante, 0 si décroissante', () => {
    expect(rsi(pts([...Array(20).keys()]), 14).every((p) => p.value === 100)).toBe(true);
    expect(rsi(pts([...Array(20).keys()].reverse()), 14).every((p) => p.value === 0)).toBe(true);
  });

  it('rsi : valeur de référence (exemple StockCharts : 70.53 avec moyennes arrondies, 70.46 en exact)', () => {
    const data = [44.34, 44.09, 44.15, 43.61, 44.33, 44.83, 45.1, 45.42, 45.84, 46.08, 45.89, 46.03, 45.61, 46.28, 46.28];
    expect(rsi(pts(data), 14)[0].value).toBeCloseTo(70.464, 2);
  });

  it('macd : hist = line - signal', () => {
    const m = macd(pts([...Array(60).keys()].map((i) => Math.sin(i / 5) * 10 + i)));
    const line = new Map(m.line.map((p) => [p.time, p.value]));
    const sig = new Map(m.signal.map((p) => [p.time, p.value]));
    for (const h of m.hist) expect(h.value).toBeCloseTo(line.get(h.time)! - sig.get(h.time)!);
  });
});
