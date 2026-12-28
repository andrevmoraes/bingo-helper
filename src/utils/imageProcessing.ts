import type { BingoCellValue, CropRect } from '../types/bingo';

export interface ProcessedCellImages {
  row: number;
  col: number;
  /** High-contrast binarized canvas data URL optimized for Tesseract.js */
  ocrDataUrl: string;
  /** Alternative softer grayscale/tight-cropped variant for fallback OCR pass */
  fallbackDataUrl: string;
  /** Original cropped cell image for human visual review */
  previewDataUrl: string;
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não foi possível carregar a imagem selecionada.'));
    img.src = src;
  });
}

export function readFileAsDataUrl(file: File | Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Falha ao ler o arquivo de imagem.'));
      }
    };
    reader.onerror = () => reject(new Error('Erro ao ler o arquivo de imagem.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Normalizes large camera photos (e.g. 4000x3000) down to a fast, crisp working resolution
 * while preserving aspect ratio.
 */
export async function normalizeImageDataUrl(src: string, maxDimension = 1600): Promise<string> {
  const img = await loadImageElement(src);
  const scale = Math.min(1, maxDimension / Math.max(img.naturalWidth, img.naturalHeight));
  const width = Math.max(1, Math.round(img.naturalWidth * scale));
  const height = Math.max(1, Math.round(img.naturalHeight * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return src;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', 0.92);
}

export async function rotateImageDataUrl(src: string, deltaDegrees: 90 | -90): Promise<string> {
  const img = await loadImageElement(src);
  const canvas = document.createElement('canvas');
  canvas.width = img.naturalHeight;
  canvas.height = img.naturalWidth;
  const ctx = canvas.getContext('2d');
  if (!ctx) return src;

  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((deltaDegrees * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);

  return canvas.toDataURL('image/jpeg', 0.92);
}

/**
 * Computes Otsu's optimal binarization threshold for a grayscale buffer (0..255).
 */
export function computeOtsuThreshold(gray: Uint8ClampedArray): number {
  const histogram = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) {
    histogram[gray[i]]++;
  }

  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) {
    sum += i * histogram[i];
  }

  let sumB = 0;
  let weightB = 0;
  let maxVariance = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    weightB += histogram[t];
    if (weightB === 0) continue;

    const weightF = total - weightB;
    if (weightF === 0) break;

    sumB += t * histogram[t];
    const meanB = sumB / weightB;
    const meanF = (sum - sumB) / weightF;
    const diff = meanB - meanF;
    const variance = weightB * weightF * diff * diff;

    if (variance > maxVariance) {
      maxVariance = variance;
      threshold = t;
    }
  }

  return threshold;
}

/**
 * Renders a cropped cell into an OCR-ready high-contrast padded canvas.
 * Automatically removes thin leftover border lines touching the edges and
 * inverts light-text-on-dark-background cells.
 */
function buildProcessedCellCanvas(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number,
  options: { binarize: boolean; thresholdBias?: number }
): string {
  const innerSize = 128;
  const pad = 28;
  const outSize = innerSize + pad * 2;

  const work = document.createElement('canvas');
  work.width = innerSize;
  work.height = innerSize;
  const wctx = work.getContext('2d', { willReadFrequently: true });
  if (!wctx) return '';

  wctx.fillStyle = '#FFFFFF';
  wctx.fillRect(0, 0, innerSize, innerSize);
  wctx.imageSmoothingEnabled = true;
  wctx.imageSmoothingQuality = 'high';
  wctx.drawImage(img, sx, sy, sw, sh, 0, 0, innerSize, innerSize);

  const imageData = wctx.getImageData(0, 0, innerSize, innerSize);
  const data = imageData.data;
  const pixelCount = innerSize * innerSize;
  const gray = new Uint8ClampedArray(pixelCount);

  let minLum = 255;
  let maxLum = 0;
  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 4;
    const lum = Math.round(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
    gray[i] = lum;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
  }

  // Contrast stretch to use full 0..255 range when contrast is sufficient
  const range = Math.max(1, maxLum - minLum);
  if (range > 18) {
    for (let i = 0; i < pixelCount; i++) {
      gray[i] = Math.min(255, Math.max(0, Math.round(((gray[i] - minLum) / range) * 255)));
    }
  }

  // Detect dark background (inverted cell) by sampling border ring
  let borderSum = 0;
  let borderCount = 0;
  for (let y = 0; y < innerSize; y++) {
    for (let x = 0; x < innerSize; x++) {
      if (x < 6 || x >= innerSize - 6 || y < 6 || y >= innerSize - 6) {
        borderSum += gray[y * innerSize + x];
        borderCount++;
      }
    }
  }
  const invert = borderCount > 0 && borderSum / borderCount < 110;
  if (invert) {
    for (let i = 0; i < pixelCount; i++) {
      gray[i] = 255 - gray[i];
    }
  }

  if (options.binarize) {
    const otsu = computeOtsuThreshold(gray);
    const threshold = Math.min(235, Math.max(30, otsu + (options.thresholdBias ?? 0)));
    const binary = new Uint8ClampedArray(pixelCount);

    for (let i = 0; i < pixelCount; i++) {
      binary[i] = gray[i] <= threshold ? 0 : 255;
    }

    // Clear residual grid borders that span >65% of an edge strip
    const edgeBand = 10;
    for (let y = 0; y < edgeBand; y++) {
      let darkTop = 0;
      let darkBot = 0;
      for (let x = 0; x < innerSize; x++) {
        if (binary[y * innerSize + x] === 0) darkTop++;
        if (binary[(innerSize - 1 - y) * innerSize + x] === 0) darkBot++;
      }
      if (darkTop > innerSize * 0.65) {
        for (let x = 0; x < innerSize; x++) binary[y * innerSize + x] = 255;
      }
      if (darkBot > innerSize * 0.65) {
        for (let x = 0; x < innerSize; x++) binary[(innerSize - 1 - y) * innerSize + x] = 255;
      }
    }
    for (let x = 0; x < edgeBand; x++) {
      let darkLeft = 0;
      let darkRight = 0;
      for (let y = 0; y < innerSize; y++) {
        if (binary[y * innerSize + x] === 0) darkLeft++;
        if (binary[y * innerSize + (innerSize - 1 - x)] === 0) darkRight++;
      }
      if (darkLeft > innerSize * 0.65) {
        for (let y = 0; y < innerSize; y++) binary[y * innerSize + x] = 255;
      }
      if (darkRight > innerSize * 0.65) {
        for (let y = 0; y < innerSize; y++) binary[y * innerSize + (innerSize - 1 - x)] = 255;
      }
    }

    for (let i = 0; i < pixelCount; i++) {
      const idx = i * 4;
      const v = binary[i];
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  } else {
    // Soft high-contrast grayscale (useful fallback for thin/faint fonts)
    for (let i = 0; i < pixelCount; i++) {
      const idx = i * 4;
      const v = gray[i] > 185 ? 255 : gray[i];
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
  }

  wctx.putImageData(imageData, 0, 0);

  const out = document.createElement('canvas');
  out.width = outSize;
  out.height = outSize;
  const octx = out.getContext('2d');
  if (!octx) return work.toDataURL('image/png');

  octx.fillStyle = '#FFFFFF';
  octx.fillRect(0, 0, outSize, outSize);
  octx.drawImage(work, pad, pad);

  return out.toDataURL('image/png');
}

function buildPreviewDataUrl(
  img: HTMLImageElement,
  sx: number,
  sy: number,
  sw: number,
  sh: number
): string {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/**
 * Slices a cropped 5x5 grid area into 24 preprocessed cells (skipping center [2][2] FREE).
 */
export async function extractAndPreprocessCells(
  imageSrc: string,
  crop: CropRect,
  marginRatio = 0.12
): Promise<ProcessedCellImages[]> {
  const img = await loadImageElement(imageSrc);
  const gridX = crop.x * img.naturalWidth;
  const gridY = crop.y * img.naturalHeight;
  const gridW = crop.width * img.naturalWidth;
  const gridH = crop.height * img.naturalHeight;

  const cellW = gridW / 5;
  const cellH = gridH / 5;

  const cells: ProcessedCellImages[] = [];

  for (let row = 0; row < 5; row++) {
    for (let col = 0; col < 5; col++) {
      if (row === 2 && col === 2) continue;

      const rawX = gridX + col * cellW;
      const rawY = gridY + row * cellH;

      const insetX = cellW * marginRatio;
      const insetY = cellH * marginRatio;
      const sx = Math.max(0, rawX + insetX);
      const sy = Math.max(0, rawY + insetY);
      const sw = Math.max(4, cellW - insetX * 2);
      const sh = Math.max(4, cellH - insetY * 2);

      // Slightly tighter inset for fallback pass to eliminate thick borders
      const tightInsetX = cellW * Math.min(0.2, marginRatio + 0.05);
      const tightInsetY = cellH * Math.min(0.2, marginRatio + 0.05);
      const fsx = Math.max(0, rawX + tightInsetX);
      const fsy = Math.max(0, rawY + tightInsetY);
      const fsw = Math.max(4, cellW - tightInsetX * 2);
      const fsh = Math.max(4, cellH - tightInsetY * 2);

      cells.push({
        row,
        col,
        ocrDataUrl: buildProcessedCellCanvas(img, sx, sy, sw, sh, { binarize: true, thresholdBias: -6 }),
        fallbackDataUrl: buildProcessedCellCanvas(img, fsx, fsy, fsw, fsh, { binarize: false }),
        previewDataUrl: buildPreviewDataUrl(img, rawX, rawY, cellW, cellH),
      });
    }
  }

  return cells;
}

/**
 * Generates a realistic synthetic printed 5x5 bingo card image on canvas so users can
 * immediately test the full camera/crop/Tesseract OCR pipeline without a physical card.
 */
export function generateSampleBingoCardImage(): {
  dataUrl: string;
  expectedGrid: BingoCellValue[][];
  suggestedCrop: CropRect;
} {
  const width = 760;
  const height = 960;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  // Deterministic-looking but fresh valid 5x5 grid
  const ranges: [number, number][] = [
    [1, 15],
    [16, 30],
    [31, 45],
    [46, 60],
    [61, 75],
  ];

  const columns: number[][] = ranges.map(([min, max]) => {
    const pool: number[] = [];
    for (let n = min; n <= max; n++) pool.push(n);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, 5);
  });

  const expectedGrid: BingoCellValue[][] = Array.from({ length: 5 }, (_, r) =>
    Array.from({ length: 5 }, (_, c) => (r === 2 && c === 2 ? null : columns[c][r]))
  );

  // Grid bounding box on the generated card
  const gridLeft = 80;
  const gridTop = 260;
  const gridSize = 600;
  const cellSize = gridSize / 5;

  if (ctx) {
    // Table surface backdrop
    ctx.fillStyle = '#E6DFD3';
    ctx.fillRect(0, 0, width, height);

    // Paper card shadow + sheet
    ctx.save();
    ctx.shadowColor = 'rgba(28, 36, 48, 0.16)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#FCFBF7';
    ctx.fillRect(48, 48, width - 96, height - 96);
    ctx.restore();

    // Decorative outer card border
    ctx.strokeStyle = '#1E2A3A';
    ctx.lineWidth = 4;
    ctx.strokeRect(64, 64, width - 128, height - 128);

    // Top title
    ctx.fillStyle = '#1E2A3A';
    ctx.font = '700 26px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CARTELA OFICIAL • 75 BOLAS', width / 2, 114);

    // B-I-N-G-O header band
    ctx.fillStyle = '#C93B2B';
    ctx.fillRect(gridLeft, 152, gridSize, 96);

    const letters = ['B', 'I', 'N', 'G', 'O'];
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 58px system-ui, -apple-system, sans-serif';
    letters.forEach((letter, c) => {
      ctx.fillText(letter, gridLeft + c * cellSize + cellSize / 2, 202);
    });

    // 5x5 cells
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(gridLeft, gridTop, gridSize, gridSize);

    ctx.strokeStyle = '#1E2A3A';
    ctx.lineWidth = 3.5;
    for (let i = 0; i <= 5; i++) {
      // Vertical
      ctx.beginPath();
      ctx.moveTo(gridLeft + i * cellSize, gridTop);
      ctx.lineTo(gridLeft + i * cellSize, gridTop + gridSize);
      ctx.stroke();
      // Horizontal
      ctx.beginPath();
      ctx.moveTo(gridLeft, gridTop + i * cellSize);
      ctx.lineTo(gridLeft + gridSize, gridTop + i * cellSize);
      ctx.stroke();
    }

    // Print numbers clearly
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const cx = gridLeft + c * cellSize + cellSize / 2;
        const cy = gridTop + r * cellSize + cellSize / 2;

        if (r === 2 && c === 2) {
          ctx.fillStyle = '#F7EFE5';
          ctx.fillRect(
            gridLeft + c * cellSize + 3,
            gridTop + r * cellSize + 3,
            cellSize - 6,
            cellSize - 6
          );
          ctx.fillStyle = '#C93B2B';
          ctx.font = '800 24px system-ui, -apple-system, sans-serif';
          ctx.fillText('★', cx, cy - 12);
          ctx.font = '700 18px system-ui, -apple-system, sans-serif';
          ctx.fillText('LIVRE', cx, cy + 18);
        } else {
          ctx.fillStyle = '#141B24';
          ctx.font = '700 52px Arial, Helvetica, sans-serif';
          ctx.fillText(String(expectedGrid[r][c]), cx, cy + 2);
        }
      }
    }

    // Subtle footer serial number
    ctx.fillStyle = '#7A8390';
    ctx.font = '500 18px monospace';
    ctx.fillText('SÉRIE #BH-2026 • MODELO DE TESTE', width / 2, height - 80);
  }

  return {
    dataUrl: canvas.toDataURL('image/png'),
    expectedGrid,
    suggestedCrop: {
      x: gridLeft / width,
      y: gridTop / height,
      width: gridSize / width,
      height: gridSize / height,
    },
  };
}
