import { createWorker, PSM, type Worker } from 'tesseract.js';
import type { QuadCrop, ScanCellResult, ScanProgress } from '../types/bingo';
import { extractAndPreprocessCells } from './imageProcessing';

const COLUMN_RANGES: ReadonlyArray<[number, number]> = [
  [1, 15],
  [16, 30],
  [31, 45],
  [46, 60],
  [61, 75],
];

let cachedWorker: Worker | null = null;
let workerPromise: Promise<Worker> | null = null;

async function getOcrWorker(onStatus?: (message: string) => void): Promise<Worker> {
  if (cachedWorker) return cachedWorker;
  if (workerPromise) return workerPromise;

  workerPromise = (async () => {
    onStatus?.('Carregando motor OCR local (primeira vez leva alguns segundos)...');
    const worker = await createWorker('eng', 1, {
      logger: (m) => {
        if (m.status === 'loading tesseract core') {
          onStatus?.('Carregando núcleo Tesseract...');
        } else if (m.status === 'loading language traineddata') {
          const pct = Math.round((m.progress || 0) * 100);
          onStatus?.(`Baixando modelo de dígitos (${pct}%)...`);
        } else if (m.status === 'initializing api') {
          onStatus?.('Inicializando leitor OCR...');
        }
      },
    });

    await worker.setParameters({
      tessedit_char_whitelist: '0123456789',
      tessedit_pageseg_mode: PSM.SINGLE_LINE,
      user_defined_dpi: '300',
    });

    cachedWorker = worker;
    return worker;
  })();

  try {
    return await workerPromise;
  } catch (err) {
    workerPromise = null;
    throw err;
  }
}

export async function terminateOcrWorker(): Promise<void> {
  if (cachedWorker) {
    await cachedWorker.terminate();
    cachedWorker = null;
    workerPromise = null;
  }
}

/**
 * Parses raw OCR text into a bingo number using column-aware bounds.
 */
export function parseOcrNumberForColumn(
  rawText: string,
  col: number
): { value: number | null; inRange: boolean; ambiguous: boolean } {
  const digits = rawText.replace(/\D/g, '');
  if (!digits) {
    return { value: null, inRange: false, ambiguous: false };
  }

  const [min, max] = COLUMN_RANGES[col] ?? [1, 75];
  const direct = parseInt(digits, 10);

  if (digits.length <= 2 && direct >= min && direct <= max) {
    return { value: direct, inRange: true, ambiguous: false };
  }

  // Sometimes a thin stray border line gets read as a leading/trailing "1" (e.g. "142" -> "42")
  if (digits.length === 3) {
    const firstTwo = parseInt(digits.slice(0, 2), 10);
    const lastTwo = parseInt(digits.slice(1, 3), 10);
    const firstValid = firstTwo >= min && firstTwo <= max;
    const lastValid = lastTwo >= min && lastTwo <= max;

    if (firstValid && !lastValid) {
      return { value: firstTwo, inRange: true, ambiguous: true };
    }
    if (lastValid && !firstValid) {
      return { value: lastTwo, inRange: true, ambiguous: true };
    }
  }

  // Keep best 2-digit guess if within 1..75, marked as out-of-range so user can quickly fix it
  if (direct >= 1 && direct <= 75) {
    return { value: direct, inRange: false, ambiguous: true };
  }

  return { value: null, inRange: false, ambiguous: true };
}

/**
 * Scans a cropped 5x5 bingo grid locally in the browser using Tesseract.js.
 * Runs cell-by-cell with dual-pass fallback when a cell is missing, low-confidence, or out of range.
 */
export async function scanBingoCardImage(
  imageSrc: string,
  quad: QuadCrop,
  options?: {
    marginRatio?: number;
    onProgress?: (progress: ScanProgress) => void;
    signal?: AbortSignal;
  }
): Promise<ScanCellResult[][]> {
  const onProgress = options?.onProgress;

  onProgress?.({
    phase: 'preprocessing',
    current: 0,
    total: 24,
    message: 'Endireitando perspectiva e recortando as 24 células...',
  });

  const cells = await extractAndPreprocessCells(imageSrc, quad, options?.marginRatio ?? 0.12);

  if (options?.signal?.aborted) {
    throw new DOMException('Escaneamento cancelado.', 'AbortError');
  }

  const worker = await getOcrWorker((message) => {
    onProgress?.({
      phase: 'loading-worker',
      current: 0,
      total: 24,
      message,
    });
  });

  const matrix: ScanCellResult[][] = Array.from({ length: 5 }, (_, row) =>
    Array.from({ length: 5 }, (_, col) => ({
      row,
      col,
      value: null,
      rawText: '',
      confidence: row === 2 && col === 2 ? 100 : 0,
      needsReview: false,
    }))
  );

  for (let i = 0; i < cells.length; i++) {
    if (options?.signal?.aborted) {
      throw new DOMException('Escaneamento cancelado.', 'AbortError');
    }

    const cell = cells[i];
    onProgress?.({
      phase: 'scanning',
      current: i + 1,
      total: cells.length,
      message: `Lendo número ${i + 1} de ${cells.length}...`,
    });

    // Pass 1: binarized high-contrast image with SINGLE_LINE
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_LINE });
    const pass1 = await worker.recognize(cell.ocrDataUrl);
    const parsed1 = parseOcrNumberForColumn(pass1.data.text, cell.col);
    const conf1 = pass1.data.confidence ?? 0;

    let bestValue = parsed1.value;
    let bestInRange = parsed1.inRange;
    let bestAmbiguous = parsed1.ambiguous;
    let bestRaw = pass1.data.text.trim();
    let bestConf = conf1;

    // Pass 2 fallback if Pass 1 wasn't clean & confident
    if (!bestInRange || bestAmbiguous || bestConf < 72 || bestValue === null) {
      await worker.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_WORD });
      const pass2 = await worker.recognize(cell.fallbackDataUrl);
      const parsed2 = parseOcrNumberForColumn(pass2.data.text, cell.col);
      const conf2 = pass2.data.confidence ?? 0;

      const pass2Better =
        (parsed2.inRange && !bestInRange) ||
        (parsed2.inRange && bestInRange && !parsed2.ambiguous && bestAmbiguous) ||
        (parsed2.inRange && bestInRange && conf2 > bestConf + 5) ||
        (bestValue === null && parsed2.value !== null);

      if (pass2Better) {
        bestValue = parsed2.value;
        bestInRange = parsed2.inRange;
        bestAmbiguous = parsed2.ambiguous;
        bestRaw = pass2.data.text.trim();
        bestConf = conf2;
      }
    }

    const [min, max] = COLUMN_RANGES[cell.col];
    let warning: string | undefined;
    let needsReview = false;

    if (bestValue === null) {
      needsReview = true;
      warning = `Não reconhecido (esperado ${min}–${max})`;
    } else if (!bestInRange) {
      needsReview = true;
      warning = `Valor ${bestValue} fora da coluna (${min}–${max})`;
    } else if (bestAmbiguous || bestConf < 68) {
      needsReview = true;
      warning = `Baixa confiança (${Math.round(bestConf)}%) — confira`;
    }

    matrix[cell.row][cell.col] = {
      row: cell.row,
      col: cell.col,
      value: bestValue,
      rawText: bestRaw,
      confidence: Math.round(bestConf),
      needsReview,
      warning,
      previewDataUrl: cell.previewDataUrl,
    };
  }

  // Flag duplicates within the same card for review
  const seen = new Map<number, Array<{ row: number; col: number }>>();
  for (let r = 0; r < 5; r++) {
    for (let c = 0; c < 5; c++) {
      const val = matrix[r][c].value;
      if (val !== null) {
        const list = seen.get(val) ?? [];
        list.push({ row: r, col: c });
        seen.set(val, list);
      }
    }
  }
  for (const [num, coords] of seen.entries()) {
    if (coords.length > 1) {
      for (const { row, col } of coords) {
        matrix[row][col].needsReview = true;
        matrix[row][col].warning = `Número ${num} duplicado na cartela`;
      }
    }
  }

  onProgress?.({
    phase: 'done',
    current: cells.length,
    total: cells.length,
    message: 'Leitura concluída! Confira os números abaixo.',
  });

  return matrix;
}
