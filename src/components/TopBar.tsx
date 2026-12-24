import { Menu, X } from 'lucide-react';
import { useState } from 'react';
import { BrandMark } from './BrandMark.tsx';

export type PageId =
  | 'landing'
  | 'dashboard'
  | 'op_terminal'
  | 'ai'
  | 'performance'
  | 'news'
  | 'risk'
  | 'about';

const NAV_ITEMS: Array<{ id: PageId; label: string }> = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'op_terminal', label: '5-Rule Chart' },
  { id: 'ai', label: 'AI Suite' },
  { id: 'performance', label: 'Performance' },
  { id: 'news', label: 'News' },
  { id: 'risk', label: 'Risk Calc' },
];

export function TopBar({
  activePage,
  onNavigate,
}: {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleNav = (id: PageId) => {
    onNavigate(id);
    setMobileOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-[#090B0E]/88 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('landing')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60 rounded"
        >
          <BrandMark className="h-6 w-6 shrink-0" />
          <span className="font-display text-[17px] font-bold tracking-tight text-white whitespace-nowrap shrink-0">
            JayZee Signal AI
          </span>
        </button>

        {/* Zone 2: Clean single-line navigation links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-400"
        >
          {NAV_ITEMS.map((item) => {
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`group relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-white' : 'hover:text-slate-100'
                }`}
              >
                {item.label}
                <span
                  className={`absolute inset-x-0 -bottom-[21px] h-[2px] transition-all duration-200 ${
                    active
                      ? 'bg-amber-400 opacity-100 scale-x-100'
                      : 'bg-amber-400/50 opacity-0 scale-x-50 group-hover:opacity-100 group-hover:scale-x-100'
                  }`}
                />
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="hidden sm:inline-flex items-center justify-center rounded-lg bg-amber-400 px-4 py-2 text-xs font-semibold text-neutral-950 transition-colors hover:bg-amber-300 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Open Live Desk
          </button>

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
            className="inline-flex md:hidden h-10 w-10 items-center justify-center rounded-lg border border-white/10 text-slate-200 hover:bg-white/5"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <nav
          aria-label="Mobile navigation"
          className="md:hidden border-t border-white/[0.08] bg-[#0D1117] px-4 py-3 space-y-1"
        >
          {NAV_ITEMS.map((item) => {
            const active = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`flex w-full items-center rounded-lg px-3 py-2.5 text-sm font-medium ${
                  active
                    ? 'bg-white/[0.07] text-white'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
}
