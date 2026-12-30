import type { BingoCard, BingoCellValue, CardColor, WinMode } from '../types/bingo';
import { CARD_COLORS, createCardId } from './bingoLogic';

/**
 * Primary storage key — kept stable across app updates so users never lose
 * their scanned cards or called numbers when new versions are deployed.
 */
export const STORAGE_KEY = 'bingo-helper:v1';
const BACKUP_STORAGE_KEY = 'bingo-helper:v1:backup';

export type KeypadSide = 'right' | 'left';
export type ThemeMode = 'system' | 'light' | 'dark';
export type VoiceMode = 'confirm' | 'auto';

export interface PersistedState {
  schemaVersion: number;
  cards: BingoCard[];
  calledNumbers: number[];
  /** Kept for backward compatibility with older backups */
  winMode: WinMode;
  winModes: WinMode[];
  soundEnabled: boolean;
  keypadSide: KeypadSide;
  themeMode: ThemeMode;
  voiceMode: VoiceMode;
  updatedAt: number;
}

const VALID_COLORS = new Set<CardColor>(CARD_COLORS.map((c) => c.id));
const VALID_MODES = new Set<WinMode>(['line', 'full', 'corners', 'x', 'horizontal', 'window']);

export const DEFAULT_PERSISTED_STATE: PersistedState = {
  schemaVersion: 3,
  cards: [],
  calledNumbers: [],
  winMode: 'line',
  winModes: ['line'],
  soundEnabled: true,
  keypadSide: 'right',
  themeMode: 'system',
  voiceMode: 'confirm',
  updatedAt: 0,
};

function sanitizeGrid(rawGrid: unknown): BingoCellValue[][] | null {
  if (!Array.isArray(rawGrid) || rawGrid.length !== 5) return null;

  const grid: BingoCellValue[][] = [];
  for (let r = 0; r < 5; r++) {
    const rawRow = rawGrid[r];
    if (!Array.isArray(rawRow) || rawRow.length !== 5) return null;
    const row: BingoCellValue[] = [];
    for (let c = 0; c < 5; c++) {
      if (r === 2 && c === 2) {
        row.push(null);
      } else {
        const val = rawRow[c];
        if (typeof val === 'number' && Number.isInteger(val) && val >= 1 && val <= 75) {
          row.push(val);
        } else {
          row.push(null);
        }
      }
    }
    grid.push(row);
  }

  return grid;
}

function sanitizeCard(raw: unknown, fallbackIndex: number): BingoCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const grid = sanitizeGrid(obj.grid);
  if (!grid) return null;

  const id = typeof obj.id === 'string' && obj.id.trim() ? obj.id : createCardId();
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim().slice(0, 40)
      : `Cartela #${fallbackIndex + 1}`;
  const color: CardColor =
    typeof obj.color === 'string' && VALID_COLORS.has(obj.color as CardColor)
      ? (obj.color as CardColor)
      : CARD_COLORS[fallbackIndex % CARD_COLORS.length].id;
  const createdAt =
    typeof obj.createdAt === 'number' && Number.isFinite(obj.createdAt)
      ? obj.createdAt
      : Date.now();

  return { id, name, color, grid, createdAt };
}

function sanitizeWinModes(rawModes: unknown, fallbackSingle: unknown): WinMode[] {
  const result: WinMode[] = [];
  if (Array.isArray(rawModes)) {
    for (const m of rawModes) {
      if (typeof m === 'string' && VALID_MODES.has(m as WinMode) && !result.includes(m as WinMode)) {
        result.push(m as WinMode);
      }
    }
  }
  if (result.length > 0) return result;
  if (typeof fallbackSingle === 'string' && VALID_MODES.has(fallbackSingle as WinMode)) {
    return [fallbackSingle as WinMode];
  }
  return ['line'];
}

/**
 * Parses and migrates raw persisted JSON from any previous or current app version
 * without discarding valid cards or called numbers.
 */
export function parsePersistedPayload(raw: string | null): PersistedState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;

    const rawCards = Array.isArray(parsed.cards) ? parsed.cards : [];
    const cards: BingoCard[] = [];
    rawCards.forEach((item, idx) => {
      const clean = sanitizeCard(item, idx);
      if (clean) cards.push(clean);
    });

    const rawCalled = Array.isArray(parsed.calledNumbers) ? parsed.calledNumbers : [];
    const seenCalled = new Set<number>();
    const calledNumbers: number[] = [];
    for (const n of rawCalled) {
      if (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 75 && !seenCalled.has(n)) {
        seenCalled.add(n);
        calledNumbers.push(n);
      }
    }

    const winModes = sanitizeWinModes(parsed.winModes, parsed.winMode);
    const winMode = winModes[0];
    const soundEnabled = typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true;
    const keypadSide: KeypadSide = parsed.keypadSide === 'left' ? 'left' : 'right';
    const themeMode: ThemeMode =
      parsed.themeMode === 'dark' || parsed.themeMode === 'light' ? parsed.themeMode : 'system';
    const voiceMode: VoiceMode = parsed.voiceMode === 'auto' ? 'auto' : 'confirm';
    const updatedAt = typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now();

    return {
      schemaVersion: 3,
      cards,
      calledNumbers,
      winMode,
      winModes,
      soundEnabled,
      keypadSide,
      themeMode,
      voiceMode,
      updatedAt,
    };
  } catch {
    return null;
  }
}

export function loadPersistedState(): PersistedState {
  if (typeof window === 'undefined') return DEFAULT_PERSISTED_STATE;

  try {
    const primary = parsePersistedPayload(window.localStorage.getItem(STORAGE_KEY));
    if (primary) return primary;

    // Fallback to shadow backup if primary key was somehow corrupted
    const backup = parsePersistedPayload(window.localStorage.getItem(BACKUP_STORAGE_KEY));
    if (backup) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(backup));
      return backup;
    }
  } catch {
    // Ignore storage access errors (e.g. private browsing restrictions)
  }

  return DEFAULT_PERSISTED_STATE;
}

export interface SaveableStateInput {
  cards: BingoCard[];
  calledNumbers: number[];
  winModes?: WinMode[];
  winMode?: WinMode;
  soundEnabled: boolean;
  keypadSide?: KeypadSide;
  themeMode?: ThemeMode;
  voiceMode?: VoiceMode;
}

function normalizeToPayload(state: SaveableStateInput): PersistedState {
  const winModes = sanitizeWinModes(state.winModes, state.winMode);
  return {
    schemaVersion: 3,
    cards: state.cards,
    calledNumbers: state.calledNumbers,
    winMode: winModes[0],
    winModes,
    soundEnabled: state.soundEnabled,
    keypadSide: state.keypadSide ?? 'right',
    themeMode: state.themeMode ?? 'system',
    voiceMode: state.voiceMode ?? 'confirm',
    updatedAt: Date.now(),
  };
}

export function savePersistedState(state: SaveableStateInput): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const serialized = JSON.stringify(normalizeToPayload(state));
    window.localStorage.setItem(STORAGE_KEY, serialized);
    window.localStorage.setItem(BACKUP_STORAGE_KEY, serialized);
    return true;
  } catch {
    return false;
  }
}

export function exportStateAsJson(state: SaveableStateInput): string {
  return JSON.stringify(normalizeToPayload(state), null, 2);
}
