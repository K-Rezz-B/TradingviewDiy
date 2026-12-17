// Outils de dessin dessinés dans un calque SVG au-dessus du chart.
// Les points sont stockés en (time, price) pour survivre au zoom/scroll et au rechargement.
import type { IChartApi, ISeriesApi, IPriceLine, Logical, SeriesType } from 'lightweight-charts';

export type Tool = 'cursor' | 'trend' | 'hline' | 'fib';
export interface Anchor { time: number; price: number }
export interface Drawing { kind: Exclude<Tool, 'cursor'>; a: Anchor; b?: Anchor }

const FIB = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const COLOR = '#2962ff';
const NS = 'http://www.w3.org/2000/svg';

export class DrawingLayer {
  tool: Tool = 'cursor';
  drawings: Drawing[] = [];
  private pending: Anchor | null = null;
  private hover: Anchor | null = null;
  private svg: SVGSVGElement;
  private priceLines: IPriceLine[] = [];
  private times: number[] = [];
  private step = 60;

  constructor(
    private chart: IChartApi,
    private series: () => ISeriesApi<SeriesType>,
    host: HTMLElement,
    private onChange: (d: Drawing[]) => void,
  ) {
    this.svg = document.createElementNS(NS, 'svg');
    this.svg.classList.add('drawings');
    host.appendChild(this.svg);
    // Clics gérés au niveau DOM : subscribeClick de la lib avale les clics rapprochés
    // (détection de double-clic). Un déplacement > 4 px = pan, pas un clic.
    let down: { x: number; y: number } | null = null;
    host.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }), true);
    host.addEventListener('pointerup', (e) => {
      if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 4) this.click(this.anchorAt(e, host));
      down = null;
    }, true);
    host.addEventListener('pointermove', (e) => (this.hover = this.anchorAt(e, host)));
    const loop = () => {
      this.render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  setTimes(times: number[]) {
    this.times = times;
    if (times.length > 1) this.step = times[times.length - 1] - times[times.length - 2];
  }

  load(d: Drawing[]) {
    this.drawings = d;
    this.pending = null;
    this.syncPriceLines();
  }

  undo() {
    this.drawings.pop();
    this.commit();
  }

  clear() {
    this.drawings = [];
    this.pending = null;
    this.commit();
  }

  cancel() {
    this.pending = null;
  }

  /** À rappeler quand la série principale est recréée (changement de type de chart). */
  syncPriceLines() {
    this.priceLines.forEach((l) => {
      try { this.series().removePriceLine(l); } catch { /* série déjà détruite */ }
    });
    this.priceLines = this.drawings
      .filter((d) => d.kind === 'hline')
      .map((d) => this.series().createPriceLine({ price: d.a.price, color: COLOR, lineWidth: 1, lineStyle: 0, axisLabelVisible: true, title: '' }));
  }

  private commit() {
    this.syncPriceLines();
    this.onChange(this.drawings);
  }

  private click(a: Anchor | null) {
    if (this.tool === 'cursor' || !a) return;
    if (this.tool === 'hline') {
      this.drawings.push({ kind: 'hline', a });
      this.commit();
    } else if (!this.pending) {
      this.pending = a;
    } else {
      this.drawings.push({ kind: this.tool, a: this.pending, b: a });
      this.pending = null;
      this.commit();
    }
  }

  /** Position souris -> (time, price), uniquement dans la zone du pane principal. */
  private anchorAt(e: PointerEvent, host: HTMLElement): Anchor | null {
    const r = host.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    if (x < 0 || x > this.chart.timeScale().width() || y < 0 || y > (this.chart.panes()[0]?.getHeight() ?? 0)) return null;
    const logical = this.chart.timeScale().coordinateToLogical(x);
    const price = this.series().coordinateToPrice(y);
    return logical === null || price === null ? null : { time: this.logicalToTime(logical), price };
  }

  // Conversion temps <-> index logique, avec extrapolation hors des données (zone future).
  private logicalToTime(l: number): number {
    const n = this.times.length;
    const i = Math.round(l);
    if (i >= 0 && i < n) return this.times[i];
    return i < 0 ? this.times[0] + i * this.step : this.times[n - 1] + (i - n + 1) * this.step;
  }

  private timeToLogical(t: number): number {
    const ts = this.times;
    const n = ts.length;
    if (!n) return 0;
    if (t > ts[n - 1]) return n - 1 + (t - ts[n - 1]) / this.step;
    if (t < ts[0]) return (t - ts[0]) / this.step;
    let lo = 0, hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ts[mid] < t) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  private xy(a: Anchor): [number, number] | null {
    const x = this.chart.timeScale().logicalToCoordinate(this.timeToLogical(a.time) as Logical);
    const y = this.series().priceToCoordinate(a.price);
    return x === null || y === null ? null : [x, y];
  }

  private render() {
    const pane = this.chart.panes()[0];
    const h = pane?.getHeight() ?? 0;
    const w = this.chart.timeScale().width();
    this.svg.setAttribute('width', String(w));
    this.svg.setAttribute('height', String(h));
    let html = '';
    const all: Drawing[] = [...this.drawings];
    if (this.pending && this.hover && this.tool !== 'cursor' && this.tool !== 'hline') {
      all.push({ kind: this.tool, a: this.pending, b: this.hover });
    }
    for (const d of all) {
      if (d.kind === 'hline' || !d.b) continue; // hline : price line native
      const p1 = this.xy(d.a);
      const p2 = this.xy(d.b);
      if (!p1 || !p2) continue;
      if (d.kind === 'trend') {
        html += `<line x1="${p1[0]}" y1="${p1[1]}" x2="${p2[0]}" y2="${p2[1]}" stroke="${COLOR}" stroke-width="2"/>`;
        html += `<circle cx="${p1[0]}" cy="${p1[1]}" r="3" fill="${COLOR}"/><circle cx="${p2[0]}" cy="${p2[1]}" r="3" fill="${COLOR}"/>`;
      } else {
        const x1 = Math.min(p1[0], p2[0]);
        const x2 = Math.max(p1[0], p2[0]);
        for (const lv of FIB) {
          const price = d.b.price + (d.a.price - d.b.price) * lv;
          const y = this.series().priceToCoordinate(price);
          if (y === null) continue;
          html += `<line x1="${x1}" y1="${y}" x2="${x2}" y2="${y}" stroke="${COLOR}" stroke-opacity=".8"/>`;
          html += `<text x="${x1 + 4}" y="${y - 3}" fill="${COLOR}" font-size="11">${lv} (${price.toFixed(2)})</text>`;
        }
        html += `<line x1="${p1[0]}" y1="${p1[1]}" x2="${p2[0]}" y2="${p2[1]}" stroke="${COLOR}" stroke-dasharray="4 4"/>`;
      }
    }
    if (this.svg.innerHTML !== html) this.svg.innerHTML = html;
  }
}
