import fs from 'node:fs';
import path from 'node:path';
import type {
  LockedZone,
  ModuleWeightConfig,
  StoredSignal,
  TradeJournalEntry,
  ZoneBreakRecord,
} from '../lib/types.ts';
import { DEFAULT_WEIGHTS } from '../lib/engine.ts';
import { log } from './logger.ts';

export interface PersistedZoneLock {
  activeZone: LockedZone | null;
  revisionCount: number;
  lastBrokenAt?: number;
  lastBrokenDir?: 'UP' | 'DOWN';
  history: ZoneBreakRecord[];
}

interface PersistedData {
  signals: StoredSignal[];
  weights: ModuleWeightConfig;
  lastCandleRun: Record<string, number>;
  journal: TradeJournalEntry[];
  zoneLocks: Record<string, PersistedZoneLock>;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'signals.json');

function ensureSafePath(target: string): void {
  if (!target.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid storage path outside data directory.');
  }
}

function readDisk(): PersistedData {
  ensureSafePath(STORE_PATH);
  if (!fs.existsSync(STORE_PATH)) {
    return {
      signals: [],
      weights: { ...DEFAULT_WEIGHTS },
      lastCandleRun: {},
      journal: [],
      zoneLocks: {},
    };
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<PersistedData>;
    return {
      signals: Array.isArray(parsed.signals) ? parsed.signals : [],
      weights: parsed.weights ? { ...DEFAULT_WEIGHTS, ...parsed.weights } : { ...DEFAULT_WEIGHTS },
      lastCandleRun: parsed.lastCandleRun && typeof parsed.lastCandleRun === 'object' ? parsed.lastCandleRun : {},
      journal: Array.isArray(parsed.journal) ? parsed.journal : [],
      zoneLocks: parsed.zoneLocks && typeof parsed.zoneLocks === 'object' ? parsed.zoneLocks : {},
    };
  } catch (err) {
    log('error', 'store_read_failed', { error: err instanceof Error ? err.message : String(err) });
    return {
      signals: [],
      weights: { ...DEFAULT_WEIGHTS },
      lastCandleRun: {},
      journal: [],
      zoneLocks: {},
    };
  }
}

let state: PersistedData = readDisk();

function persist(): void {
  ensureSafePath(STORE_PATH);
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tmpPath = path.resolve(DATA_DIR, 'signals.json.tmp');
    ensureSafePath(tmpPath);
    fs.writeFileSync(tmpPath, JSON.stringify(state, null, 2), 'utf8');
    fs.renameSync(tmpPath, STORE_PATH);
  } catch (err) {
    log('error', 'store_write_failed', { error: err instanceof Error ? err.message : String(err) });
  }
}

export function getSignals(): StoredSignal[] {
  return [...state.signals].sort((a, b) => b.createdAt - a.createdAt);
}

export function getSignalById(id: string): StoredSignal | undefined {
  return state.signals.find((s) => s.id === id);
}

export function saveSignal(signal: StoredSignal): StoredSignal {
  state.signals.unshift(signal);
  // Keep latest 500 signals bounded in the JSON store
  if (state.signals.length > 500) {
    state.signals = state.signals.slice(0, 500);
  }
  persist();
  return signal;
}

export function updateSignal(
  id: string,
  patch: Partial<StoredSignal>
): StoredSignal | null {
  const idx = state.signals.findIndex((s) => s.id === id);
  if (idx === -1) return null;
  state.signals[idx] = { ...state.signals[idx], ...patch };
  persist();
  return state.signals[idx];
}

export function deleteSignal(id: string): boolean {
  const before = state.signals.length;
  state.signals = state.signals.filter((s) => s.id !== id);
  if (state.signals.length !== before) {
    persist();
    return true;
  }
  return false;
}

export function getWeights(): ModuleWeightConfig {
  return { ...state.weights };
}

export function setWeights(weights: ModuleWeightConfig): ModuleWeightConfig {
  state.weights = { ...weights };
  persist();
  return { ...state.weights };
}

export function getLastCandleRun(key: string): number {
  return state.lastCandleRun[key] ?? 0;
}

export function setLastCandleRun(key: string, ts: number): void {
  state.lastCandleRun[key] = ts;
  persist();
}

export function getJournalEntries(): TradeJournalEntry[] {
  return [...state.journal].sort((a, b) => b.createdAt - a.createdAt);
}

export function saveJournalEntry(entry: TradeJournalEntry): TradeJournalEntry {
  state.journal.unshift(entry);
  if (state.journal.length > 200) {
    state.journal = state.journal.slice(0, 200);
  }
  persist();
  return entry;
}

export function deleteJournalEntry(id: string): boolean {
  const before = state.journal.length;
  state.journal = state.journal.filter((j) => j.id !== id);
  if (state.journal.length !== before) {
    persist();
    return true;
  }
  return false;
}

export function getZoneLock(key: string): PersistedZoneLock {
  const existing = state.zoneLocks[key];
  if (!existing) {
    return { activeZone: null, revisionCount: 0, history: [] };
  }
  return {
    activeZone: existing.activeZone ? { ...existing.activeZone } : null,
    revisionCount: existing.revisionCount ?? 0,
    lastBrokenAt: existing.lastBrokenAt,
    lastBrokenDir: existing.lastBrokenDir,
    history: Array.isArray(existing.history) ? [...existing.history] : [],
  };
}

export function setZoneLock(key: string, record: PersistedZoneLock): void {
  state.zoneLocks[key] = {
    activeZone: record.activeZone ? { ...record.activeZone } : null,
    revisionCount: record.revisionCount,
    lastBrokenAt: record.lastBrokenAt,
    lastBrokenDir: record.lastBrokenDir,
    history: record.history.slice(0, 12),
  };
  persist();
}

