# JayZee Signal AI

Live quantitative trading signal platform for **XAUUSD (Gold)** and **BTCUSD (Bitcoin)** combining real market feeds, technical confirmation, liquidity heatmaps, order-flow footprints, macro news sentiment, schema-validated AI analysis, risk sizing, and real outcome tracking.

## Architecture
- **Frontend**: React + TypeScript + Tailwind CSS v4 + Framer Motion + Recharts + TradingView Advanced Chart widget
- **Backend**: Node.js + Express (`server.ts`) with Server-Sent Events (`/api/stream`), REST endpoints, and an automated background outcome/candle-close worker
- **Persistence**: Atomic server-side JSON store (`data/signals.json`) for zero-config preview execution, plus a full production **PostgreSQL Prisma schema** (`prisma/schema.prisma`) for containerized deployment
- **Data Providers**:
  - `BTCUSD`: Real-time spot, OHLCV (`M5`, `M15`, `H1`, `H4`, `D1`), depth order book, and aggregated trades from Binance public REST (with Coinbase Exchange automatic fallback)
  - `XAUUSD`: Swappable `MarketDataProvider` supporting **OANDA**, **Twelve Data**, and **Polygon** via env vars, falling back transparently to real **PAXG/USDT** (1:1 LBMA physical-gold-backed spot token) labeled as a proxy when FX broker keys are unset
- **LLM Analysis**: Server-side Anthropic Claude API (`ANTHROPIC_API_KEY`) or Gemini Interactions API (`GEMINI_API_KEY`) with strict Zod schema validation and spot-price grounding guard

## Quick Start
```bash
cp .env.example .env
npm install
npm run dev
```
Open `http://localhost:3000`.

## Running Tests & Checks
```bash
npm test          # Unit tests (indicators, R:R calc, signal engine, outcome tracking)
npm run lint      # Strict TypeScript check
npm run build     # Production build
```

## 24/7 Deployment
### Docker Compose (Web + Worker + PostgreSQL)
```bash
docker compose up -d --build
```
### PM2
```bash
npm run build
pm2 start ecosystem.config.cjs
```
### Health Check
`GET /api/health` returns server uptime, feed status, LLM provider status, and stored signal count.

## Disclaimer
Signals and AI analyses are for educational and analytical purposes only and do not constitute financial advice. Trading XAUUSD and cryptocurrencies involves significant risk of loss.
