import type { BingoCard, WinMode } from '../types/bingo';

const STORAGE_KEY = 'bingo-helper:v1';

export interface PersistedState {
  cards: BingoCard[];
  calledNumbers: number[];
  winMode: WinMode;
  soundEnabled: boolean;
}

const DEFAULT_STATE: PersistedState = {
  cards: [],
  calledNumbers: [],
  winMode: 'line',
  soundEnabled: true,
};

export function loadPersistedState(): PersistedState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_STATE;
    const parsed = JSON.parse(raw) as Partial<PersistedState>;

    const cards = Array.isArray(parsed.cards) ? parsed.cards : [];
    const calledNumbers = Array.isArray(parsed.calledNumbers)
      ? parsed.calledNumbers.filter((n): n is number => Number.isInteger(n) && n >= 1 && n <= 75)
      : [];
    const winMode: WinMode =
      parsed.winMode === 'line' ||
      parsed.winMode === 'full' ||
      parsed.winMode === 'corners' ||
      parsed.winMode === 'x' ||
      parsed.winMode === 'horizontal'
        ? parsed.winMode
        : 'line';
    const soundEnabled = typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true;

    return { cards, calledNumbers, winMode, soundEnabled };
  } catch {
    return DEFAULT_STATE;
  }
}

export function savePersistedState(state: PersistedState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
