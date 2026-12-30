import type {
  BingoCard,
  BingoCellValue,
  BingoLetter,
  CardColor,
  CardEvaluation,
  CellCoord,
  CellValidationError,
  GridValidationResult,
  WinMode,
} from '../types/bingo';

export const BINGO_LETTERS: readonly BingoLetter[] = ['B', 'I', 'N', 'G', 'O'] as const;

export const COLUMN_RANGES: ReadonlyArray<readonly [number, number]> = [
  [1, 15],
  [16, 30],
  [31, 45],
  [46, 60],
  [61, 75],
] as const;

export const CARD_COLORS: ReadonlyArray<{
  id: CardColor;
  label: string;
  hex: string;
}> = [
  { id: 'vermilion', label: 'Vermelho', hex: '#D94436' },
  { id: 'cobalt', label: 'Azul', hex: '#285999' },
  { id: 'emerald', label: 'Verde', hex: '#1B7A54' },
  { id: 'ochre', label: 'Mostarda', hex: '#C68216' },
  { id: 'terracotta', label: 'Terracota', hex: '#B85432' },
  { id: 'slate', label: 'Grafite', hex: '#38465A' },
];

export const WIN_MODES: ReadonlyArray<{
  id: WinMode;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'line',
    label: 'Linha, Coluna ou Diagonal',
    shortLabel: 'Tradicional',
    description: 'Completa qualquer linha horizontal, vertical ou diagonal.',
  },
  {
    id: 'full',
    label: 'Cartela Cheia',
    shortLabel: 'Cartela Cheia',
    description: 'Todos os 24 números da cartela precisam ser sorteados.',
  },
  {
    id: 'horizontal',
    label: 'Qualquer Linha Horizontal',
    shortLabel: 'Linha',
    description: 'Completa qualquer uma das 5 linhas horizontais.',
  },
  {
    id: 'window',
    label: 'Janelinha (em volta do livre)',
    shortLabel: 'Janelinha',
    description: 'Todos os 8 números ao redor do espaço livre central.',
  },
  {
    id: 'corners',
    label: 'Quatro Cantos',
    shortLabel: '4 Cantos',
    description: 'Os quatro números nos cantos da cartela.',
  },
  {
    id: 'x',
    label: 'Cruzamento em X',
    shortLabel: 'Em X',
    description: 'As duas diagonais completas formando um X.',
  },
];

export function cellKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function getLetterForNumber(n: number): BingoLetter | null {
  if (!Number.isInteger(n) || n < 1 || n > 75) return null;
  const idx = Math.floor((n - 1) / 15);
  return BINGO_LETTERS[idx] ?? null;
}

export function formatBingoNumber(n: number): string {
  const letter = getLetterForNumber(n);
  const padded = String(n).padStart(2, '0');
  return letter ? `${letter}-${padded}` : padded;
}

export function isValidNumberForColumn(n: number, col: number): boolean {
  const range = COLUMN_RANGES[col];
  if (!range || !Number.isInteger(n)) return false;
  return n >= range[0] && n <= range[1];
}

export function createEmptyGrid(): BingoCellValue[][] {
  return Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => null));
}

export function validateCardGrid(grid: BingoCellValue[][]): GridValidationResult {
  const errors: CellValidationError[] = [];
  const errorMap = new Map<string, CellValidationError>();
  const seen = new Map<number, CellCoord[]>();

  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      if (row === 2 && col === 2) continue;

      const value = grid[row]?.[col] ?? null;
      const [min, max] = COLUMN_RANGES[col];
      const letter = BINGO_LETTERS[col];

      if (value === null) {
        const err: CellValidationError = {
          row,
          col,
          reason: 'empty',
          message: `Preencha um número entre ${min} e ${max} (coluna ${letter}).`,
        };
        errors.push(err);
        errorMap.set(cellKey(row, col), err);
        continue;
      }

      if (!isValidNumberForColumn(value, col)) {
        const err: CellValidationError = {
          row,
          col,
          reason: 'range',
          message: `Na coluna ${letter}, o número precisa ficar entre ${min} e ${max}.`,
        };
        errors.push(err);
        errorMap.set(cellKey(row, col), err);
      }

      const list = seen.get(value) ?? [];
      list.push({ row, col });
      seen.set(value, list);
    }
  }

  for (const [value, coords] of seen.entries()) {
    if (coords.length > 1) {
      for (const { row, col } of coords) {
        const err: CellValidationError = {
          row,
          col,
          reason: 'duplicate',
          message: `O número ${value} aparece repetido nesta cartela.`,
        };
        errors.push(err);
        // Only overwrite if there wasn't already a more specific range error
        if (!errorMap.has(cellKey(row, col))) {
          errorMap.set(cellKey(row, col), err);
        }
      }
    }
  }

  return {
    isValid: errors.length === 0,
    errors,
    errorMap,
  };
}

interface PatternDef {
  name: string;
  cells: CellCoord[];
}

function getPatternsForMode(mode: WinMode): PatternDef[] {
  const rows: PatternDef[] = Array.from({ length: 5 }, (_, r) => ({
    name: `Linha ${r + 1}`,
    cells: Array.from({ length: 5 }, (_, c) => ({ row: r, col: c })),
  }));

  const cols: PatternDef[] = Array.from({ length: 5 }, (_, c) => ({
    name: `Coluna ${BINGO_LETTERS[c]}`,
    cells: Array.from({ length: 5 }, (_, r) => ({ row: r, col: c })),
  }));

  const diagMain: PatternDef = {
    name: 'Diagonal Principal',
    cells: Array.from({ length: 5 }, (_, i) => ({ row: i, col: i })),
  };

  const diagAnti: PatternDef = {
    name: 'Diagonal Secundária',
    cells: Array.from({ length: 5 }, (_, i) => ({ row: i, col: 4 - i })),
  };

  switch (mode) {
    case 'line':
      return [...rows, ...cols, diagMain, diagAnti];
    case 'horizontal':
      return rows;
    case 'window':
      return [
        {
          name: 'Janelinha',
          cells: [
            { row: 1, col: 1 },
            { row: 1, col: 2 },
            { row: 1, col: 3 },
            { row: 2, col: 1 },
            { row: 2, col: 2 },
            { row: 2, col: 3 },
            { row: 3, col: 1 },
            { row: 3, col: 2 },
            { row: 3, col: 3 },
          ],
        },
      ];
    case 'corners':
      return [
        {
          name: 'Quatro Cantos',
          cells: [
            { row: 0, col: 0 },
            { row: 0, col: 4 },
            { row: 4, col: 0 },
            { row: 4, col: 4 },
          ],
        },
      ];
    case 'x': {
      const seen = new Set<string>();
      const cells: CellCoord[] = [];
      for (const coord of [...diagMain.cells, ...diagAnti.cells]) {
        const key = cellKey(coord.row, coord.col);
        if (!seen.has(key)) {
          seen.add(key);
          cells.push(coord);
        }
      }
      return [{ name: 'Cruzamento em X', cells }];
    }
    case 'full': {
      const cells: CellCoord[] = [];
      for (let r = 0; r < 5; r++) {
        for (let c = 0; c < 5; c++) {
          cells.push({ row: r, col: c });
        }
      }
      return [{ name: 'Cartela Cheia', cells }];
    }
  }
}

function getPatternsForModes(modesInput: WinMode | readonly WinMode[]): PatternDef[] {
  const modes = Array.isArray(modesInput) ? modesInput : [modesInput];
  const seenNames = new Set<string>();
  const combined: PatternDef[] = [];

  for (const mode of modes) {
    for (const pattern of getPatternsForMode(mode)) {
      if (!seenNames.has(pattern.name)) {
        seenNames.add(pattern.name);
        combined.push(pattern);
      }
    }
  }

  return combined.length > 0 ? combined : getPatternsForMode('line');
}

export function isCellMarked(
  grid: BingoCellValue[][],
  row: number,
  col: number,
  calledSet: ReadonlySet<number>
): boolean {
  if (row === 2 && col === 2) return true; // FREE space is always marked
  const value = grid[row]?.[col];
  return typeof value === 'number' && calledSet.has(value);
}

/**
 * Evaluates a bingo card against the set of called numbers and one or more active win modes.
 * Computes winning patterns, winning cells, exact "por 1!" missing numbers, and progress.
 */
export function evaluateCard(
  card: BingoCard,
  calledSet: ReadonlySet<number>,
  modes: WinMode | readonly WinMode[]
): CardEvaluation {
  let markedCount = 0;
  let totalNumbers = 0;

  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      if (r === 2 && c === 2) continue;
      const val = card.grid[r]?.[c];
      if (typeof val === 'number') {
        totalNumbers++;
        if (calledSet.has(val)) markedCount++;
      }
    }
  }

  const patterns = getPatternsForModes(modes);
  const winningPatternNames: string[] = [];
  const winningCellKeys = new Set<string>();
  const missingNumbersSet = new Set<number>();
  const almostWinCellKeys = new Set<string>();
  let bestPatternProgress = 0;

  for (const pattern of patterns) {
    let requiredCount = 0;
    let matchedCount = 0;
    const missingCoords: Array<{ coord: CellCoord; value: number }> = [];

    for (const coord of pattern.cells) {
      if (coord.row === 2 && coord.col === 2) continue; // FREE always counts as satisfied
      const value = card.grid[coord.row]?.[coord.col];
      requiredCount++;
      if (typeof value === 'number' && calledSet.has(value)) {
        matchedCount++;
      } else if (typeof value === 'number') {
        missingCoords.push({ coord, value });
      }
    }

    if (requiredCount > 0) {
      const progress = matchedCount / requiredCount;
      if (progress > bestPatternProgress) {
        bestPatternProgress = progress;
      }

      if (matchedCount === requiredCount) {
        winningPatternNames.push(pattern.name);
        for (const coord of pattern.cells) {
          winningCellKeys.add(cellKey(coord.row, coord.col));
        }
      } else if (missingCoords.length === 1 && matchedCount === requiredCount - 1) {
        const [{ coord, value }] = missingCoords;
        missingNumbersSet.add(value);
        almostWinCellKeys.add(cellKey(coord.row, coord.col));
      }
    }
  }

  const isWinner = winningPatternNames.length > 0;
  const missingForWin = Array.from(missingNumbersSet).sort((a, b) => a - b);

  return {
    isWinner,
    winningPatternNames,
    winningCellKeys,
    missingForWin: isWinner && patterns.length === winningPatternNames.length ? [] : missingForWin,
    almostWinCellKeys:
      isWinner && patterns.length === winningPatternNames.length
        ? new Set<string>()
        : almostWinCellKeys,
    markedCount,
    totalNumbers,
    bestPatternProgress,
  };
}

export function findCardsContainingNumber(
  cards: BingoCard[],
  num: number
): Array<{ card: BingoCard; row: number; col: number }> {
  const hits: Array<{ card: BingoCard; row: number; col: number }> = [];
  for (const card of cards) {
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (r === 2 && c === 2) continue;
        if (card.grid[r]?.[c] === num) {
          hits.push({ card, row: r, col: c });
        }
      }
    }
  }
  return hits;
}

export function generateRandomGrid(): BingoCellValue[][] {
  const columns = COLUMN_RANGES.map(([min, max]) => {
    const pool: number[] = [];
    for (let n = min; n <= max; n++) pool.push(n);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, 5);
  });

  return Array.from({ length: 5 }, (_, row) =>
    Array.from({ length: 5 }, (_, col) => (row === 2 && col === 2 ? null : columns[col][row]))
  );
}

export function createCardId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `card-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function generateRandomCard(name = 'Cartela #1', color: CardColor = 'vermilion'): BingoCard {
  return {
    id: createCardId(),
    name,
    color,
    grid: generateRandomGrid(),
    createdAt: Date.now(),
  };
}
