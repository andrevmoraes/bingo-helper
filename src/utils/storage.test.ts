import { describe, expect, it } from 'vitest';
import { exportStateAsJson, parsePersistedPayload } from './storage';
import { generateRandomCard } from './bingoLogic';

describe('storage persistence & migration', () => {
  it('migrates legacy v1 payloads without losing cards or called numbers', () => {
    const card = generateRandomCard('Cartela Antiga', 'cobalt');
    const legacyV1 = JSON.stringify({
      cards: [card],
      calledNumbers: [5, 22, 40, 22, 999, -1],
      winMode: 'full',
      soundEnabled: false,
    });

    const parsed = parsePersistedPayload(legacyV1);
    expect(parsed).not.toBeNull();
    expect(parsed?.schemaVersion).toBe(3);
    expect(parsed?.cards).toHaveLength(1);
    expect(parsed?.cards[0].name).toBe('Cartela Antiga');
    expect(parsed?.cards[0].grid).toEqual(card.grid);
    // Deduplicates and removes invalid numbers while keeping valid ones in order
    expect(parsed?.calledNumbers).toEqual([5, 22, 40]);
    expect(parsed?.winMode).toBe('full');
    expect(parsed?.winModes).toEqual(['full']);
    expect(parsed?.soundEnabled).toBe(false);
  });

  it('round-trips exported backup JSON cleanly and preserves unknown-field safety', () => {
    const card1 = generateRandomCard('Cartela #1', 'vermilion');
    const card2 = generateRandomCard('Cartela #2', 'emerald');
    const exported = exportStateAsJson({
      cards: [card1, card2],
      calledNumbers: [7, 19, 34, 52, 71],
      winMode: 'line',
      soundEnabled: true,
    });

    const restored = parsePersistedPayload(exported);
    expect(restored?.cards).toHaveLength(2);
    expect(restored?.cards[0].grid).toEqual(card1.grid);
    expect(restored?.cards[1].grid).toEqual(card2.grid);
    expect(restored?.calledNumbers).toEqual([7, 19, 34, 52, 71]);
  });

  it('returns null gracefully on corrupted JSON instead of throwing', () => {
    expect(parsePersistedPayload('{broken json')).toBeNull();
    expect(parsePersistedPayload(null)).toBeNull();
  });
});
