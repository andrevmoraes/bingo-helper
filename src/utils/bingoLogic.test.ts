import { describe, expect, it } from 'vitest';
import type { BingoCard } from '../types/bingo';
import {
  evaluateCard,
  findCardsContainingNumber,
  formatBingoNumber,
  generateRandomCard,
  getLetterForNumber,
  validateCardGrid,
} from './bingoLogic';
import { parseOcrNumberForColumn } from './ocrScanner';

const SAMPLE_CARD: BingoCard = {
  id: 'test-1',
  name: 'Cartela Teste',
  color: 'vermilion',
  createdAt: 1,
  grid: [
    [1, 16, 31, 46, 61],
    [2, 17, 32, 47, 62],
    [3, 18, null, 48, 63],
    [4, 19, 34, 49, 64],
    [5, 20, 35, 50, 65],
  ],
};

describe('bingoLogic', () => {
  it('maps numbers 1..75 to B-I-N-G-O letters properly', () => {
    expect(getLetterForNumber(1)).toBe('B');
    expect(getLetterForNumber(15)).toBe('B');
    expect(getLetterForNumber(16)).toBe('I');
    expect(getLetterForNumber(31)).toBe('N');
    expect(getLetterForNumber(46)).toBe('G');
    expect(getLetterForNumber(75)).toBe('O');
    expect(getLetterForNumber(0)).toBeNull();
    expect(getLetterForNumber(76)).toBeNull();
    expect(formatBingoNumber(7)).toBe('B-07');
    expect(formatBingoNumber(64)).toBe('O-64');
  });

  it('validates column ranges, empty cells, and duplicates', () => {
    expect(validateCardGrid(SAMPLE_CARD.grid).isValid).toBe(true);

    const invalidGrid = SAMPLE_CARD.grid.map((row) => [...row]);
    invalidGrid[0][0] = 20; // Out of B range (1-15) and duplicate of [4][1]
    invalidGrid[1][1] = null; // Missing value
    const result = validateCardGrid(invalidGrid);

    expect(result.isValid).toBe(false);
    expect(result.errorMap.get('0,0')?.reason).toBe('range');
    expect(result.errorMap.get('1,1')?.reason).toBe('empty');
    expect(result.errorMap.get('4,1')?.reason).toBe('duplicate');
  });

  it('detects "Por 1!" missing numbers and horizontal line win', () => {
    const almost = evaluateCard(SAMPLE_CARD, new Set([1, 16, 31, 46]), 'line');
    expect(almost.isWinner).toBe(false);
    expect(almost.missingForWin).toEqual([61]);
    expect(almost.almostWinCellKeys.has('0,4')).toBe(true);

    const won = evaluateCard(SAMPLE_CARD, new Set([1, 16, 31, 46, 61]), 'line');
    expect(won.isWinner).toBe(true);
    expect(won.winningPatternNames).toContain('Linha 1');
    expect(won.missingForWin).toEqual([]);
  });

  it('counts center FREE space automatically for diagonal and middle column wins', () => {
    // Diagonal only needs 4 numbers because [2][2] is FREE
    const diagAlmost = evaluateCard(SAMPLE_CARD, new Set([1, 17, 49]), 'line');
    expect(diagAlmost.isWinner).toBe(false);
    expect(diagAlmost.missingForWin).toEqual([65]);

    const diagWon = evaluateCard(SAMPLE_CARD, new Set([1, 17, 49, 65]), 'line');
    expect(diagWon.isWinner).toBe(true);
    expect(diagWon.winningPatternNames).toContain('Diagonal Principal');
  });

  it('supports corners, X, and full card win modes', () => {
    const cornersWon = evaluateCard(SAMPLE_CARD, new Set([1, 61, 5, 65]), 'corners');
    expect(cornersWon.isWinner).toBe(true);

    const xAlmost = evaluateCard(SAMPLE_CARD, new Set([1, 17, 49, 65, 61, 47, 19]), 'x');
    expect(xAlmost.isWinner).toBe(false);
    expect(xAlmost.missingForWin).toEqual([5]);

    const xWon = evaluateCard(SAMPLE_CARD, new Set([1, 17, 49, 65, 61, 47, 19, 5]), 'x');
    expect(xWon.isWinner).toBe(true);

    const allNumbers = SAMPLE_CARD.grid.flat().filter((n): n is number => n !== null);
    const fullAlmost = evaluateCard(SAMPLE_CARD, new Set(allNumbers.slice(0, 23)), 'full');
    expect(fullAlmost.isWinner).toBe(false);
    expect(fullAlmost.missingForWin).toEqual([allNumbers[23]]);

    const fullWon = evaluateCard(SAMPLE_CARD, new Set(allNumbers), 'full');
    expect(fullWon.isWinner).toBe(true);

    // Janelinha: 8 cells around center [2][2]
    const windowNums = [17, 32, 47, 18, 48, 19, 34, 49];
    const windowAlmost = evaluateCard(SAMPLE_CARD, new Set(windowNums.slice(0, 7)), 'window');
    expect(windowAlmost.isWinner).toBe(false);
    expect(windowAlmost.missingForWin).toEqual([49]);

    const windowWon = evaluateCard(SAMPLE_CARD, new Set(windowNums), 'window');
    expect(windowWon.isWinner).toBe(true);
    expect(windowWon.winningPatternNames).toContain('Janelinha');
  });

  it('generates valid random cards and finds numbers across multiple cards', () => {
    const randomCard = generateRandomCard('Aleatória', 'cobalt');
    expect(validateCardGrid(randomCard.grid).isValid).toBe(true);
    expect(randomCard.grid[2][2]).toBeNull();

    const hits = findCardsContainingNumber([SAMPLE_CARD], 48);
    expect(hits).toHaveLength(1);
    expect(hits[0]).toMatchObject({ row: 2, col: 3 });
  });
});

describe('parseOcrNumberForColumn', () => {
  it('parses clean column numbers and strips stray grid-line digits', () => {
    expect(parseOcrNumberForColumn(' 07 \n', 0)).toEqual({
      value: 7,
      inRange: true,
      ambiguous: false,
    });
    // Stray leading '1' from left grid line before '42' in column N (31..45)
    expect(parseOcrNumberForColumn('142', 2)).toEqual({
      value: 42,
      inRange: true,
      ambiguous: true,
    });
    // Out of column range
    expect(parseOcrNumberForColumn('68', 0)).toEqual({
      value: 68,
      inRange: false,
      ambiguous: true,
    });
  });
});
