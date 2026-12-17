import './style.css';
import {
  AreaSeries, CandlestickSeries, ColorType, CrosshairMode, HistogramSeries, LineSeries, LineStyle,
  createChart, type ISeriesApi, type MouseEventParams, type SeriesType, type Time, type UTCTimestamp,
} from 'lightweight-charts';
import { INTERVALS, fetchCandles, fetchTickers, streamCandles, type Interval } from './data';
import { DrawingLayer, type Drawing, type Tool } from './drawings';
import { bollinger, closes, ema, macd, rsi, sma, type Candle, type Point } from './indicators';

// ---------- État persistant ----------
type IndicatorId = 'vol' | 'sma20' | 'sma50' | 'ema200' | 'bb' | 'rsi' | 'macd';
type ChartType = 'candles' | 'line' | 'area';
interface State {
  symbol: string;
  interval: Interval;
  chartType: ChartType;
  indicators: IndicatorId[];
  watchlist: string[];
  drawings: Record<string, Drawing[]>;
}

const KEY = 'chartix:v1';
const DEFAULT: State = {
  symbol: 'BTCUSDT',
  interval: '1h',
  chartType: 'candles',
  indicators: ['vol', 'sma20', 'sma50'],
  watchlist: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'ADAUSDT', 'DOGEUSDT', 'LINKUSDT'],
  drawings: {},
};
const state: State = { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
const save = () => localStorage.setItem(KEY, JSON.stringify(state));

const INDICATORS: { id: IndicatorId; label: string }[] = [
  { id: 'vol', label: 'Volume' },
  { id: 'sma20', label: 'SMA 20' },
  { id: 'sma50', label: 'SMA 50' },
  { id: 'ema200', label: 'EMA 200' },
  { id: 'bb', label: 'Bollinger (20, 2)' },
  { id: 'rsi', label: 'RSI 14' },
  { id: 'macd', label: 'MACD (12, 26, 9)' },
];

const TOOLS: { id: Tool; icon: string; title: string }[] = [
  { id: 'cursor', icon: '⌖', title: 'Curseur (Échap)' },
  { id: 'trend', icon: '╱', title: 'Ligne de tendance (2 clics)' },
  { id: 'hline', icon: '―', title: 'Ligne horizontale (1 clic)' },
  { id: 'fib', icon: 'ƒ', title: 'Retracement de Fibonacci (2 clics)' },
];

const UP = '#26a69a';
const DOWN = '#ef5350';
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ---------- Chart ----------
const host = $('chart');
const chart = createChart(host, {
  autoSize: true,
  layout: { background: { type: ColorType.Solid, color: '#131722' }, textColor: '#d1d4dc', panes: { separatorColor: '#2a2e39' } },
  grid: { vertLines: { color: '#1f2430' }, horzLines: { color: '#1f2430' } },
  crosshair: { mode: CrosshairMode.Normal },
  rightPriceScale: { borderColor: '#2a2e39' },
  timeScale: { borderColor: '#2a2e39', timeVisible: true, rightOffset: 8 },
});

let candles: Candle[] = [];
let main: ISeriesApi<SeriesType>;
let indicatorSeries: ISeriesApi<SeriesType>[] = [];
let stopStream: () => void = () => {};

function createMain() {
  if (main) chart.removeSeries(main);
  if (state.chartType === 'candles') {
    main = chart.addSeries(CandlestickSeries, { upColor: UP, downColor: DOWN, borderVisible: false, wickUpColor: UP, wickDownColor: DOWN });
  } else if (state.chartType === 'line') {
    main = chart.addSeries(LineSeries, { color: '#2962ff', lineWidth: 2 });
  } else {
    main = chart.addSeries(AreaSeries, { lineColor: '#2962ff', topColor: 'rgba(41,98,255,.4)', bottomColor: 'rgba(41,98,255,0)' });
  }
}

const toMain = (c: Candle) =>
  state.chartType === 'candles'
    ? { time: c.time as UTCTimestamp, open: c.open, high: c.high, low: c.low, close: c.close }
    : { time: c.time as UTCTimestamp, value: c.close };

const line = (pts: Point[]) => pts.map((p) => ({ time: p.time as UTCTimestamp, value: p.value }));

/** Recrée toutes les séries d'indicateurs (simple et robuste : quelques ms pour 1000 bougies). */
function renderIndicators() {
  indicatorSeries.forEach((s) => chart.removeSeries(s));
  indicatorSeries = [];
  while (chart.panes().length > 1) chart.removePane(1);
  const on = (id: IndicatorId) => state.indicators.includes(id);
  const cl = closes(candles);
  const add = <T extends SeriesType>(s: ISeriesApi<T>) => (indicatorSeries.push(s), s);
  const overlay = { lastValueVisible: false, priceLineVisible: false, crosshairMarkerVisible: false, lineWidth: 1 as const };

  if (on('vol')) {
    const v = add(chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false }));
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    v.setData(candles.map((c) => ({ time: c.time as UTCTimestamp, value: c.volume, color: c.close >= c.open ? 'rgba(38,166,154,.4)' : 'rgba(239,83,80,.4)' })));
  }
  if (on('sma20')) add(chart.addSeries(LineSeries, { ...overlay, color: '#f7a600', title: 'SMA20' })).setData(line(sma(cl, 20)));
  if (on('sma50')) add(chart.addSeries(LineSeries, { ...overlay, color: '#e040fb', title: 'SMA50' })).setData(line(sma(cl, 50)));
  if (on('ema200')) add(chart.addSeries(LineSeries, { ...overlay, color: '#00bcd4', lineWidth: 2, title: 'EMA200' })).setData(line(ema(cl, 200)));
  if (on('bb')) {
    const b = bollinger(cl);
    const o = { ...overlay, color: 'rgba(41,98,255,.7)' };
    add(chart.addSeries(LineSeries, { ...o, title: 'BB' })).setData(line(b.upper));
    add(chart.addSeries(LineSeries, { ...o, lineStyle: LineStyle.Dashed })).setData(line(b.middle));
    add(chart.addSeries(LineSeries, o)).setData(line(b.lower));
  }
  let pane = 1;
  if (on('rsi')) {
    const s = add(chart.addSeries(LineSeries, { color: '#7e57c2', lineWidth: 1, title: 'RSI 14', priceLineVisible: false }, pane));
    s.setData(line(rsi(cl)));
    s.createPriceLine({ price: 70, color: '#787b86', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '' });
    s.createPriceLine({ price: 30, color: '#787b86', lineStyle: LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false, title: '' });
    pane++;
  }
  if (on('macd')) {
    const m = macd(cl);
    add(chart.addSeries(HistogramSeries, { priceLineVisible: false, lastValueVisible: false }, pane)).setData(
      m.hist.map((p) => ({ time: p.time as UTCTimestamp, value: p.value, color: p.value >= 0 ? 'rgba(38,166,154,.6)' : 'rgba(239,83,80,.6)' })),
    );
    add(chart.addSeries(LineSeries, { color: '#2962ff', lineWidth: 1, title: 'MACD', priceLineVisible: false }, pane)).setData(line(m.line));
    add(chart.addSeries(LineSeries, { color: '#ff6d00', lineWidth: 1, title: 'Signal', priceLineVisible: false }, pane)).setData(line(m.signal));
  }
  chart.panes().forEach((p, i) => p.setStretchFactor(i === 0 ? 3 : 1));
}

// ---------- Légende OHLC ----------
const fmt = (n: number) => (n >= 1000 ? n.toFixed(2) : n >= 1 ? n.toFixed(4) : n.toPrecision(4));
const fmtVol = (n: number) => Intl.NumberFormat('fr-FR', { notation: 'compact', maximumFractionDigits: 2 }).format(n);

function updateLegend(p?: MouseEventParams<Time>) {
  const t = p?.time as number | undefined;
  const c = (t !== undefined && candles.find((x) => x.time === t)) || candles[candles.length - 1];
  if (!c) return;
  const prev = candles[candles.indexOf(c) - 1] ?? c;
  const ch = c.close - prev.close;
  const cls = ch >= 0 ? 'up' : 'down';
  $('legend').innerHTML = `
    <div class="title">${state.symbol} · ${state.interval}</div>
    <div class="row ${cls}">
      <span>O ${fmt(c.open)}</span><span>H ${fmt(c.high)}</span><span>L ${fmt(c.low)}</span><span>C ${fmt(c.close)}</span>
      <span>${ch >= 0 ? '+' : ''}${fmt(ch)} (${((ch / prev.close) * 100).toFixed(2)}%)</span>
      <span style="color:#787b86">Vol ${fmtVol(c.volume)}</span>
    </div>`;
}
chart.subscribeCrosshairMove(updateLegend);

// ---------- Dessins ----------
const drawings = new DrawingLayer(chart, () => main, $('chart'), (d) => {
  state.drawings[state.symbol] = d;
  save();
});

function setTool(t: Tool) {
  drawings.tool = t;
  drawings.cancel();
  document.querySelectorAll<HTMLButtonElement>('#tools [data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
}

// ---------- Chargement ----------
async function load() {
  stopStream();
  $('status').textContent = 'Chargement…';
  const { candles: data, demo } = await fetchCandles(state.symbol, state.interval);
  candles = data;
  main.setData(candles.map(toMain));
  drawings.setTimes(candles.map((c) => c.time));
  drawings.load(state.drawings[state.symbol] ?? []);
  renderIndicators();
  chart.timeScale().fitContent();
  chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, candles.length - 150), to: candles.length + 8 });
  updateLegend();
  const st = $('status');
  st.textContent = demo ? '⚠ Données démo (Binance injoignable)' : '● Temps réel · Binance';
  st.classList.toggle('demo', demo);
  if (!demo) {
    let lastRender = 0;
    stopStream = streamCandles(state.symbol, state.interval, (c) => {
      const last = candles[candles.length - 1];
      if (last && c.time === last.time) candles[candles.length - 1] = c;
      else if (!last || c.time > last.time) {
        candles.push(c);
        drawings.setTimes(candles.map((x) => x.time));
      } else return;
      main.update(toMain(c));
      // Les indicateurs sont recalculés au plus une fois par seconde.
      if (Date.now() - lastRender > 1000) {
        lastRender = Date.now();
        renderIndicators();
      }
      updateLegend();
    });
  }
  renderUI();
}

// ---------- UI ----------
function renderUI() {
  ($('symbol') as HTMLInputElement).value = state.symbol;
  ($('chartType') as HTMLSelectElement).value = state.chartType;
  document.querySelectorAll<HTMLButtonElement>('#intervals button').forEach((b) => b.classList.toggle('active', b.dataset.iv === state.interval));
  document.querySelectorAll<HTMLInputElement>('#indicators input').forEach((i) => (i.checked = state.indicators.includes(i.value as IndicatorId)));
  $('symbols').innerHTML = state.watchlist.map((s) => `<option value="${s}">`).join('');
  renderWatchlist();
}

let tickers = new Map<string, { last: number; changePct: number }>();
function renderWatchlist() {
  $('wl').innerHTML = state.watchlist
    .map((s) => {
      const t = tickers.get(s);
      const cls = t && t.changePct < 0 ? 'down' : 'up';
      return `<li data-sym="${s}" class="${s === state.symbol ? 'current' : ''}">
        <span class="sym">${s}</span>
        <span>${t ? fmt(t.last) : '…'}</span>
        <span class="${cls}">${t ? `${t.changePct >= 0 ? '+' : ''}${t.changePct.toFixed(2)}%` : ''}</span>
        <button class="rm" data-rm="${s}" title="Retirer">✕</button>
      </li>`;
    })
    .join('');
}

async function refreshTickers() {
  if (!state.watchlist.length) return;
  tickers = new Map((await fetchTickers(state.watchlist)).map((t) => [t.symbol, t]));
  renderWatchlist();
}

function setSymbol(sym: string) {
  sym = sym.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!sym || sym === state.symbol) return renderUI();
  state.symbol = sym;
  save();
  load();
}

function initUI() {
  $('intervals').innerHTML = INTERVALS.map((iv) => `<button data-iv="${iv}">${iv}</button>`).join('');
  $('intervals').addEventListener('click', (e) => {
    const iv = (e.target as HTMLElement).dataset.iv as Interval | undefined;
    if (!iv || iv === state.interval) return;
    state.interval = iv;
    save();
    load();
  });

  $('indicators').innerHTML = INDICATORS.map((i) => `<label><input type="checkbox" value="${i.id}"> ${i.label}</label>`).join('');
  $('indicators').addEventListener('change', (e) => {
    const input = e.target as HTMLInputElement;
    const id = input.value as IndicatorId;
    state.indicators = input.checked ? [...state.indicators, id] : state.indicators.filter((x) => x !== id);
    save();
    renderIndicators();
  });

  $('chartType').addEventListener('change', (e) => {
    state.chartType = (e.target as HTMLSelectElement).value as ChartType;
    save();
    createMain();
    main.setData(candles.map(toMain));
    drawings.syncPriceLines();
  });

  const symInput = $('symbol') as HTMLInputElement;
  symInput.addEventListener('keydown', (e) => e.key === 'Enter' && (setSymbol(symInput.value), symInput.blur()));
  symInput.addEventListener('change', () => setSymbol(symInput.value));

  $('tools').innerHTML =
    TOOLS.map((t) => `<button data-tool="${t.id}" title="${t.title}">${t.icon}</button>`).join('') +
    '<hr><button id="undo" title="Annuler le dernier dessin (Ctrl+Z)">↶</button><button id="clear" title="Effacer tous les dessins">🗑</button>';
  $('tools').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.tool) setTool(b.dataset.tool as Tool);
    else if (b.id === 'undo') drawings.undo();
    else if (b.id === 'clear' && confirm('Effacer tous les dessins de ce symbole ?')) drawings.clear();
  });

  $('wl').addEventListener('click', (e) => {
    const el = e.target as HTMLElement;
    if (el.dataset.rm) {
      state.watchlist = state.watchlist.filter((s) => s !== el.dataset.rm);
      save();
      return renderUI();
    }
    const li = el.closest('li');
    if (li?.dataset.sym) setSymbol(li.dataset.sym);
  });
  $('wlAdd').addEventListener('click', () => {
    if (state.watchlist.includes(state.symbol)) return;
    state.watchlist.push(state.symbol);
    save();
    renderUI();
    refreshTickers();
  });

  document.addEventListener('keydown', (e) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.key === 'Escape') setTool('cursor');
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') drawings.undo();
  });
  // Ferme le menu indicateurs quand on clique ailleurs.
  document.addEventListener('click', (e) => {
    const d = document.querySelector('details.dropdown') as HTMLDetailsElement;
    if (!d.contains(e.target as Node)) d.open = false;
  });
}

initUI();
createMain();
setTool('cursor');
load();
refreshTickers();
setInterval(refreshTickers, 15000);
