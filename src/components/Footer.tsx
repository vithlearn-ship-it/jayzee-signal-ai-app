import type { PageId } from './TopBar.tsx';

export function Footer({ onNavigate }: { onNavigate: (page: PageId) => void }) {
  return (
    <footer className="border-t border-white/[0.08] bg-[#090B0E] mt-16">
      <div className="mx-auto max-w-[1440px] px-4 sm:px-6 lg:px-8 py-10">
        <div className="flex flex-col gap-6 md:flex-row md:items-start md:justify-between">
          <div className="max-w-xl space-y-2">
            <p className="font-display text-sm font-semibold text-white">JayZee Signal AI</p>
            <p className="text-xs leading-relaxed text-slate-400">
              Signals, technical scores, and AI market assessments are generated for educational and
              analytical purposes only and do not constitute financial advice. Trading leveraged
              instruments such as XAUUSD and cryptocurrencies carries substantial risk of loss and
              may not be suitable for all investors. Past or tracked performance does not guarantee
              future results.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-400">
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => onNavigate('performance')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Performance
            </button>
            <button
              type="button"
              onClick={() => onNavigate('news')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              News
            </button>
            <button
              type="button"
              onClick={() => onNavigate('risk')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Risk Calc
            </button>
            <button
              type="button"
              onClick={() => onNavigate('about')}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Disclaimer &amp; About
            </button>
          </div>
        </div>
        <div className="mt-6 pt-5 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-slate-500">
          <span>© {new Date().getFullYear()} JayZee Signal AI</span>
          <span>Live market analytics for XAUUSD &amp; BTCUSD</span>
        </div>
      </div>
    </footer>
  );
}
