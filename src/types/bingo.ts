export type BingoCellValue = number | null;

export type BingoLetter = 'B' | 'I' | 'N' | 'G' | 'O';

export type CardColor =
  | 'vermilion'
  | 'cobalt'
  | 'emerald'
  | 'ochre'
  | 'terracotta'
  | 'slate';

export interface BingoCard {
  id: string;
  name: string;
  color: CardColor;
  /** 5x5 matrix: grid[row][col], where grid[2][2] is always null (FREE space) */
  grid: BingoCellValue[][];
  createdAt: number;
}

export type WinMode = 'line' | 'full' | 'corners' | 'x' | 'horizontal' | 'window';

export interface CellCoord {
  row: number;
  col: number;
}

export interface CardEvaluation {
  isWinner: boolean;
  winningPatternNames: string[];
  /** Set of "row,col" keys that belong to at least one completed winning pattern */
  winningCellKeys: Set<string>;
  /** Numbers that, if called next, immediately complete a winning pattern on this card */
  missingForWin: number[];
  /** Set of "row,col" keys corresponding to missingForWin numbers */
  almostWinCellKeys: Set<string>;
  markedCount: number;
  totalNumbers: number;
  bestPatternProgress: number; // 0 to 1
}

export interface CellValidationError {
  row: number;
  col: number;
  reason: 'empty' | 'range' | 'duplicate';
  message: string;
}

export interface GridValidationResult {
  isValid: boolean;
  errors: CellValidationError[];
  errorMap: Map<string, CellValidationError>;
}

/** Normalized crop rectangle (0..1 relative to image width/height) */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Normalized 2D point (0..1 relative to image width/height) */
export interface Point2D {
  x: number;
  y: number;
}

/** Four independent corners (clockwise: top-left, top-right, bottom-right, bottom-left) */
export interface QuadCrop {
  tl: Point2D;
  tr: Point2D;
  br: Point2D;
  bl: Point2D;
}

export interface ScanCellResult {
  row: number;
  col: number;
  value: number | null;
  rawText: string;
  confidence: number;
  needsReview: boolean;
  warning?: string;
  /** Cropped raw visual preview of this cell from the original photo */
  previewDataUrl?: string;
}

export interface ScanProgress {
  phase: 'loading-worker' | 'preprocessing' | 'scanning' | 'done';
  current: number;
  total: number;
  message: string;
}

export interface CallFeedback {
  number: number;
  letter: BingoLetter;
  matchedCards: Array<{ id: string; name: string; color: CardColor }>;
  alreadyCalled: boolean;
  action: 'added' | 'removed';
  timestamp: number;
}
