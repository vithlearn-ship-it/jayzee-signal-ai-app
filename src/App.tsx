/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { AboutPage } from './components/AboutPage.tsx';
import { AISuitePage } from './components/AISuitePage.tsx';
import { DashboardPage } from './components/DashboardPage.tsx';
import { Footer } from './components/Footer.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import { NewsPanel } from './components/NewsPanel.tsx';
import { OPTerminalPage } from './components/OPTerminalPage.tsx';
import { PerformancePage } from './components/PerformancePage.tsx';
import { RiskCalculator } from './components/RiskCalculator.tsx';
import { TopBar, type PageId } from './components/TopBar.tsx';
import type { AIModuleKind, NewsReport, SymbolPair, TickerSnapshot } from './lib/types.ts';

function NewsPage() {
  const [report, setReport] = useState<NewsReport | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/news');
      if (res.ok) {
        setReport((await res.json()) as NewsReport);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
          Macro &amp; Crypto News Sentiment
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Live financial RSS scanning for Fed policy, CPI, NFP, gold bullion, and Bitcoin flows.
        </p>
      </div>
      <NewsPanel report={report} onRefresh={() => void load()} refreshing={loading} fullPage />
    </div>
  );
}

function RiskPage({ defaultSymbol }: { defaultSymbol: SymbolPair }) {
  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
          Risk &amp; Position Size Calculator
        </h1>
        <p className="mt-1 text-sm text-slate-400">
          Compute exact XAUUSD standard lots or BTC units from account balance, risk percentage, and stop distance.
        </p>
      </div>
      <RiskCalculator defaultSymbol={defaultSymbol} />
    </div>
  );
}

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('landing');
  const [symbol, setSymbol] = useState<SymbolPair>('XAUUSD');
  const [selectedAIModule, setSelectedAIModule] = useState<AIModuleKind>('market_analyst');
  const [liveTickers, setLiveTickers] = useState<Partial<Record<SymbolPair, TickerSnapshot>>>({});
  const [sseConnected, setSseConnected] = useState(false);

  const openAIModule = (mod: AIModuleKind) => {
    setSelectedAIModule(mod);
    setActivePage('ai');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    const es = new EventSource('/api/stream');

    es.onopen = () => {
      setSseConnected(true);
    };

    es.addEventListener('ticker', (ev) => {
      try {
        const ticker = JSON.parse((ev as MessageEvent).data) as TickerSnapshot;
        setLiveTickers((prev) => ({ ...prev, [ticker.symbol]: ticker }));
        setSseConnected(true);
      } catch {
        // ignore malformed event
      }
    });

    es.onerror = () => {
      setSseConnected(false);
    };

    return () => {
      es.close();
    };
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-[#090B0E] text-slate-100">
      <TopBar activePage={activePage} onNavigate={setActivePage} />

      <main className="flex-1">
        {activePage === 'landing' && (
          <LandingPage
            tickers={liveTickers}
            onNavigate={setActivePage}
            onSelectSymbol={setSymbol}
          />
        )}
        {activePage === 'dashboard' && (
          <DashboardPage
            symbol={symbol}
            onSymbolChange={setSymbol}
            liveTickers={liveTickers}
            sseConnected={sseConnected}
            onOpenPerformance={() => setActivePage('performance')}
            onOpenAIModule={openAIModule}
            onOpenFiveRuleTerminal={() => {
              setActivePage('op_terminal');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        )}
        {activePage === 'op_terminal' && (
          <OPTerminalPage
            liveTickers={liveTickers}
            sseConnected={sseConnected}
          />
        )}
        {activePage === 'ai' && (
          <AISuitePage
            symbol={symbol}
            onSymbolChange={setSymbol}
            initialModule={selectedAIModule}
          />
        )}
        {activePage === 'performance' && (
          <PerformancePage onGoDashboard={() => setActivePage('dashboard')} />
        )}
        {activePage === 'news' && <NewsPage />}
        {activePage === 'risk' && <RiskPage defaultSymbol={symbol} />}
        {activePage === 'about' && <AboutPage />}
      </main>

      <Footer onNavigate={setActivePage} />
    </div>
  );
}
