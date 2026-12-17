# Chartix — plateforme de charting DIY

Version custom d'une plateforme de charting type TradingView, construite sur
[lightweight-charts](https://github.com/tradingview/lightweight-charts) (librairie open source Apache-2.0 publiée par TradingView).

## Fonctionnalités

- Bougies / ligne / aire, 7 unités de temps (1m → 1w)
- Données crypto Binance en temps réel (REST + WebSocket, sans clé API)
- Repli automatique sur des données démo si Binance est injoignable
- Indicateurs : Volume, SMA 20/50, EMA 200, Bollinger, RSI 14, MACD (panneaux séparés)
- Dessins : ligne de tendance, ligne horizontale, retracement de Fibonacci
  (Échap = curseur, Ctrl+Z = annuler)
- Watchlist avec variation 24 h, légende OHLC au survol
- Tout est sauvegardé dans le `localStorage`

## Démarrer

```bash
npm install
npm run dev      # http://localhost:5173
npm test         # tests des indicateurs
npm run build    # build statique dans dist/
```

## Structure

| Fichier | Rôle |
|---|---|
| `src/indicators.ts` | Indicateurs purs (SMA, EMA, Bollinger, RSI Wilder, MACD) + tests |
| `src/data.ts` | API Binance market-data (`data-api.binance.vision`) + générateur démo |
| `src/drawings.ts` | Calque SVG des outils de dessin, ancrés en (temps, prix) |
| `src/main.ts` | UI, chart, panneaux, watchlist, persistance |
