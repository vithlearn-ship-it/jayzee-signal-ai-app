import type { FiveRuleVerdict, SetupArchetype } from './types.ts';

export type UiLang = 'km' | 'en';

const STORAGE_KEY = 'jayzee_ui_lang';

export function getSavedUiLang(): UiLang {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    if (val === 'en' || val === 'km') return val;
  } catch {
    // ignore storage access issues
  }
  return 'km';
}

export function saveUiLang(lang: UiLang): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // ignore storage access issues
  }
}

export function localizeVerdict(verdict: FiveRuleVerdict | undefined, lang: UiLang): string {
  if (lang === 'en') {
    switch (verdict) {
      case 'BUY_BIG':
        return 'BUY BIG';
      case 'SELL_BIG':
        return 'SELL BIG';
      case 'BUY_SETUP':
        return 'BUY SETUP';
      case 'SELL_SETUP':
        return 'SELL SETUP';
      default:
        return 'WAIT';
    }
  }
  switch (verdict) {
    case 'BUY_BIG':
      return 'ទិញធំ · BUY BIG';
    case 'SELL_BIG':
      return 'លក់ធំ · SELL BIG';
    case 'BUY_SETUP':
      return 'ត្រៀមទិញ · SETUP';
    case 'SELL_SETUP':
      return 'ត្រៀមលក់ · SETUP';
    default:
      return 'រង់ចាំ · WAIT';
  }
}

export function localizeRuleTitle(id: '01' | '02' | '03' | '04' | '05', fallback: string, lang: UiLang): string {
  if (lang === 'en') return fallback;
  switch (id) {
    case '01':
      return 'OP (តម្លៃបើក)';
    case '02':
      return '10-MA (ពណ៌ទៀន)';
    case '03':
      return 'MLP (កម្រិតកណ្តាល)';
    case '04':
      return 'KSI (កម្លាំងទិញ/លក់)';
    case '05':
      return 'Diamond (បំបែកពិត)';
  }
}

export function localizeRuleTagline(id: '01' | '02' | '03' | '04' | '05', fallback: string, lang: UiLang): string {
  if (lang === 'en') return fallback;
  switch (id) {
    case '01':
      return 'លើ OP ទិញ · ក្រោម OP លក់';
    case '02':
      return 'លឿង = ទិញ · ក្រហម = លក់';
    case '03':
      return 'ចំណុចស្ទុះ/ទ្រតម្លៃថ្ងៃមុន';
    case '04':
      return 'បៃតង = កើន · ក្រហម = លក់ចេញ';
    case '05':
      return 'តម្រង 6 ចំណុចការពារ Fakeout';
  }
}

export function localizeArchetype(archetype: SetupArchetype | undefined, fallback: string, lang: UiLang): string {
  if (lang === 'en' || !archetype) return fallback;
  switch (archetype) {
    case 'CLEAN_BREAKOUT':
      return 'បំបែកច្បាស់ · Clean Breakout';
    case 'PULLBACK_CONTINUATION':
      return 'ចូលពេល Pullback';
    case 'MEAN_REVERSION_EXTREME':
      return 'តម្លៃហួសកម្រិត · ប្រយ័ត្នត្រឡប់';
    case 'LIQUIDITY_SWEEP':
      return 'អន្ទាក់ Stop-Sweep';
    case 'DEAD_CHOP':
      return 'ផ្សារញាក់ · ឈរមើលសិន';
    default:
      return 'កំពុងបង្កើតសញ្ញា';
  }
}

export function localizeRiskLabel(multiplier: 0 | 0.25 | 0.5 | 1, fallback: string, lang: UiLang): string {
  if (lang === 'en') return fallback;
  switch (multiplier) {
    case 1:
      return 'ទំហំពេញ (1.0×)';
    case 0.5:
      return 'ពាក់កណ្តាល (0.5×)';
    case 0.25:
      return 'សាកល្បងតិច (0.25×)';
    default:
      return 'ឈរមើល (0.0×)';
  }
}

export const TAB_LABELS: Record<
  'synergy' | 'ktrend' | 'zone' | 'rule' | 'm5' | 'gates' | 'audit' | 'assistant',
  { en: string; km: string }
> = {
  synergy: { en: 'Playbook', km: 'យុទ្ធសាស្ត្រ' },
  ktrend: { en: 'K Trend', km: 'K Trend' },
  zone: { en: 'Zone Lock', km: 'ចាក់សោតំបន់' },
  rule: { en: '5 Rules', km: '5 ក្បួន' },
  m5: { en: 'M5 Shield', km: 'ការពារ M5' },
  gates: { en: 'Gates', km: 'តម្រងផ្សារ' },
  audit: { en: 'Audit', km: 'ស្ថិតិ' },
  assistant: { en: 'AI Ask', km: 'សួរ AI' },
};
