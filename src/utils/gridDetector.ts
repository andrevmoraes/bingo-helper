import type { Point2D, QuadCrop } from '../types/bingo';
import {
  computeUnitSquareToQuadHomography,
  loadImageElement,
  projectUnitPoint,
  rectToQuad,
  warpQuadToSquareCanvas,
} from './imageProcessing';

export interface GridDetectionResult {
  detected: boolean;
  quad: QuadCrop;
  confidence: number; // 0..1
  headerTrimmed: boolean;
  reason: string;
}

const FALLBACK_QUAD: QuadCrop = rectToQuad({
  x: 0.1,
  y: 0.22,
  width: 0.8,
  height: 0.66,
});

function cross2D(o: Point2D, a: Point2D, b: Point2D): number {
  return (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
}

/** Andrew's monotone chain convex hull — O(n log n) */
function computeConvexHull(points: Point2D[]): Point2D[] {
  if (points.length <= 3) return points;
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));

  const lower: Point2D[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross2D(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point2D[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross2D(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function quadArea(q: QuadCrop): number {
  const pts = [q.tl, q.tr, q.br, q.bl];
  let sum = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) * 0.5;
}

function orderQuadClockwise(pts: [Point2D, Point2D, Point2D, Point2D]): QuadCrop {
  const bySum = [...pts].sort((a, b) => a.x + a.y - (b.x + b.y));
  const tl = bySum[0];
  const br = bySum[3];
  const rem = [bySum[1], bySum[2]];
  // Point with larger x - y is top-right, smaller x - y is bottom-left
  const [tr, bl] = rem[0].x - rem[0].y >= rem[1].x - rem[1].y ? [rem[0], rem[1]] : [rem[1], rem[0]];
  return { tl, tr, br, bl };
}

/**
 * Extracts the best 4 corners from a convex hull by initializing from diagonal
 * extremes and iteratively maximizing the enclosed quadrilateral area.
 */
function fitQuadToHull(hull: Point2D[]): QuadCrop | null {
  if (hull.length < 4) return null;

  let tlIdx = 0;
  let brIdx = 0;
  let trIdx = 0;
  let blIdx = 0;

  for (let i = 1; i < hull.length; i++) {
    const p = hull[i];
    if (p.x + p.y < hull[tlIdx].x + hull[tlIdx].y) tlIdx = i;
    if (p.x + p.y > hull[brIdx].x + hull[brIdx].y) brIdx = i;
    if (p.x - p.y > hull[trIdx].x - hull[trIdx].y) trIdx = i;
    if (p.x - p.y < hull[blIdx].x - hull[blIdx].y) blIdx = i;
  }

  const indices = [tlIdx, trIdx, brIdx, blIdx];

  // Greedy max-area refinement (3 passes over the 4 vertices)
  for (let pass = 0; pass < 3; pass++) {
    for (let k = 0; k < 4; k++) {
      let bestIdx = indices[k];
      let bestArea = quadArea(
        orderQuadClockwise([hull[indices[0]], hull[indices[1]], hull[indices[2]], hull[indices[3]]])
      );
      for (let i = 0; i < hull.length; i++) {
        if (i === indices[(k + 1) % 4] || i === indices[(k + 2) % 4] || i === indices[(k + 3) % 4]) {
          continue;
        }
        const trial: [Point2D, Point2D, Point2D, Point2D] = [
          hull[k === 0 ? i : indices[0]],
          hull[k === 1 ? i : indices[1]],
          hull[k === 2 ? i : indices[2]],
          hull[k === 3 ? i : indices[3]],
        ];
        const a = quadArea(orderQuadClockwise(trial));
        if (a > bestArea) {
          bestArea = a;
          bestIdx = i;
        }
      }
      indices[k] = bestIdx;
    }
  }

  return orderQuadClockwise([
    hull[indices[0]],
    hull[indices[1]],
    hull[indices[2]],
    hull[indices[3]],
  ]);
}

/**
 * Finds the best regular grid spacing (numCells equal intervals) in a 1D projection signal.
 * Scores how strongly dark grid lines align at start + k * step for k = 0..numCells.
 */
function findBestRegularGridSpan(
  lineSignal: Float32Array,
  numCells: number,
  minSpanFrac: number,
  maxSpanFrac: number
): { start: number; end: number; score: number } | null {
  const n = lineSignal.length;
  // Smooth signal with 3-tap kernel so 1-2px line shifts still register cleanly
  const smooth = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const a = lineSignal[Math.max(0, i - 1)];
    const b = lineSignal[i];
    const c = lineSignal[Math.min(n - 1, i + 1)];
    smooth[i] = 0.25 * a + 0.5 * b + 0.25 * c;
  }

  let mean = 0;
  for (let i = 0; i < n; i++) mean += smooth[i];
  mean /= n;

  const minSpan = Math.max(numCells * 10, Math.round(n * minSpanFrac));
  const maxSpan = Math.min(n - 1, Math.round(n * maxSpanFrac));

  let bestScore = -Infinity;
  let bestStart = 0;
  let bestEnd = n - 1;

  const stepSearch = 2;
  for (let span = minSpan; span <= maxSpan; span += stepSearch) {
    const cellStep = span / numCells;
    const maxStart = n - 1 - span;
    for (let start = 0; start <= maxStart; start += stepSearch) {
      let lineSum = 0;
      let minLinePeak = Infinity;
      let midSum = 0;

      for (let k = 0; k <= numCells; k++) {
        const pos = Math.round(start + k * cellStep);
        // Take local max within +-2px to allow slight paper warp
        let peak = smooth[pos];
        if (pos > 0 && smooth[pos - 1] > peak) peak = smooth[pos - 1];
        if (pos + 1 < n && smooth[pos + 1] > peak) peak = smooth[pos + 1];
        if (pos > 1 && smooth[pos - 2] > peak) peak = smooth[pos - 2];
        if (pos + 2 < n && smooth[pos + 2] > peak) peak = smooth[pos + 2];

        lineSum += peak;
        if (peak < minLinePeak) minLinePeak = peak;

        if (k < numCells) {
          const mid = Math.round(start + (k + 0.5) * cellStep);
          midSum += smooth[mid];
        }
      }

      const avgLine = lineSum / (numCells + 1);
      const avgMid = midSum / numCells;

      // Grid lines should be significantly stronger than cell interiors AND consistent across all lines
      const contrast = avgLine - avgMid;
      const consistency = minLinePeak - mean * 0.4;
      const score = contrast * 0.72 + consistency * 0.28 + (span / n) * 0.04;

      if (score > bestScore) {
        bestScore = score;
        bestStart = start;
        bestEnd = start + span;
      }
    }
  }

  if (bestScore <= 0.04) return null;
  return {
    start: bestStart / (n - 1),
    end: bestEnd / (n - 1),
    score: bestScore,
  };
}

/**
 * Inspects a flat rectified candidate region (300x300) to:
 * 1) Tighten onto the exact 5 columns (B-I-N-G-O) and 5 (or 6) rows using line projections.
 * 2) Detect and skip the top B-I-N-G-O header row automatically (whether it's a 6th grid row
 *    or a dark/colored header band above the 5x5 numbers).
 */
function refineRectifiedGridAndHeader(
  flatCanvas: HTMLCanvasElement,
  quadAspectRatio: number
): {
  uMin: number;
  uMax: number;
  vMin: number;
  vMax: number;
  headerTrimmed: boolean;
  lineConfidence: number;
} {
  const size = flatCanvas.width;
  const ctx = flatCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { uMin: 0, uMax: 1, vMin: 0, vMax: 1, headerTrimmed: false, lineConfidence: 0 };
  }

  const rgba = ctx.getImageData(0, 0, size, size).data;
  const gray = new Uint8ClampedArray(size * size);
  const sat = new Float32Array(size * size);

  for (let i = 0; i < size * size; i++) {
    const r = rgba[i * 4];
    const g = rgba[i * 4 + 1];
    const b = rgba[i * 4 + 2];
    gray[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
    const maxC = Math.max(r, g, b);
    const minC = Math.min(r, g, b);
    sat[i] = maxC > 0 ? (maxC - minC) / maxC : 0;
  }

  // Adaptive dark-pixel mask for clean line projection (immune to shadows)
  const darkMask = new Uint8Array(size * size);
  let totalGray = 0;
  for (let i = 0; i < gray.length; i++) totalGray += gray[i];
  const globalMean = totalGray / gray.length;
  const darkThresh = Math.min(185, globalMean * 0.84);

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const idx = y * size + x;
      // Either dark ink pixel OR strong horizontal/vertical gradient
      const gx = Math.abs(gray[idx + 1] - gray[idx - 1]);
      const gy = Math.abs(gray[idx + size] - gray[idx - size]);
      if (gray[idx] < darkThresh || gx > 32 || gy > 32) {
        darkMask[idx] = 1;
      }
    }
  }

  // Compute 1D vertical and horizontal line projection profiles (fraction of dark/edge pixels per col/row)
  const colProj = new Float32Array(size);
  const rowProj = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    let rowHits = 0;
    const rowOffset = y * size;
    for (let x = 0; x < size; x++) {
      const m = darkMask[rowOffset + x];
      if (m) {
        rowHits++;
        colProj[x]++;
      }
    }
    rowProj[y] = rowHits / size;
  }
  for (let x = 0; x < size; x++) {
    colProj[x] /= size;
  }

  // Find the 5-column horizontal span (B-I-N-G-O columns)
  const colSpan = findBestRegularGridSpan(colProj, 5, 0.52, 1.0);
  const uMin = colSpan ? colSpan.start : 0;
  const uMax = colSpan ? colSpan.end : 1;

  // Recompute row projection strictly inside the detected 5-column x-range for razor-sharp accuracy
  const xStart = Math.max(0, Math.round(uMin * (size - 1)));
  const xEnd = Math.min(size - 1, Math.round(uMax * (size - 1)));
  const spanW = Math.max(1, xEnd - xStart + 1);
  const innerRowProj = new Float32Array(size);
  for (let y = 0; y < size; y++) {
    let hits = 0;
    const rowOffset = y * size;
    for (let x = xStart; x <= xEnd; x++) {
      if (darkMask[rowOffset + x]) hits++;
    }
    innerRowProj[y] = hits / spanW;
  }

  // Compare 5-row grid vs 6-row grid (5 numbers rows + 1 B-I-N-G-O header row)
  const span5 = findBestRegularGridSpan(innerRowProj, 5, 0.45, 1.0);
  const span6 = findBestRegularGridSpan(innerRowProj, 6, 0.55, 1.0);

  let vMin = span5 ? span5.start : 0;
  let vMax = span5 ? span5.end : 1;
  let headerTrimmed = false;
  let rowScore = span5 ? span5.score : 0;

  // Helper: check whether row 0 of a 6-row span looks visually like a B-I-N-G-O header
  const checkTopBandIsHeader = (topFrac: number, botFrac: number, rows: number): boolean => {
    const bandH = (botFrac - topFrac) / rows;
    const measureBand = (bandIdx: number) => {
      const y0 = Math.max(0, Math.round((topFrac + bandIdx * bandH + bandH * 0.15) * (size - 1)));
      const y1 = Math.min(size - 1, Math.round((topFrac + (bandIdx + 1) * bandH - bandH * 0.15) * (size - 1)));
      let lumSum = 0;
      let satSum = 0;
      let count = 0;
      for (let y = y0; y <= y1; y++) {
        const off = y * size;
        for (let x = xStart + 2; x <= xEnd - 2; x++) {
          lumSum += gray[off + x];
          satSum += sat[off + x];
          count++;
        }
      }
      return count > 0 ? { lum: lumSum / count, sat: satSum / count } : { lum: 255, sat: 0 };
    };

    const topStats = measureBand(0);
    let bodyLum = 0;
    let bodySat = 0;
    for (let r = 1; r < rows; r++) {
      const st = measureBand(r);
      bodyLum += st.lum;
      bodySat += st.sat;
    }
    bodyLum /= rows - 1;
    bodySat /= rows - 1;

    const darkerHeader = bodyLum - topStats.lum > 24;
    const colorfulHeader = topStats.sat - bodySat > 0.12;
    return darkerHeader || colorfulHeader;
  };

  if (span6) {
    const topBandLooksHeader = checkTopBandIsHeader(span6.start, span6.end, 6);
    // A 6-row grid (with B-I-N-G-O row included) is taller than wide (aspect < ~0.94)
    const span6Wins =
      (span6.score > rowScore * 0.94 && topBandLooksHeader) ||
      (span6.score > rowScore * 1.06 && quadAspectRatio < 0.94);

    if (span6Wins) {
      const rowHeight = (span6.end - span6.start) / 6;
      vMin = span6.start + rowHeight; // Skip row 0 (B-I-N-G-O header!)
      vMax = span6.end;
      headerTrimmed = true;
      rowScore = span6.score;
    }
  }

  // Additional check: if span5 captured 5 rows but row 0 itself is a colored BINGO header
  // (happens rarely if bottom row was outside quad), don't trim; instead check if span5
  // already cleanly skipped a colored header band right above vMin!
  if (!headerTrimmed && vMin > 0.12) {
    // Check if the region right above vMin looks like a colored/dark B-I-N-G-O header banner
    const headerTop = Math.max(0, vMin - (vMax - vMin) / 5);
    const isBannerAbove = checkTopBandIsHeader(headerTop, vMax, 6);
    if (isBannerAbove) {
      headerTrimmed = true;
    }
  }

  const colScore = colSpan ? colSpan.score : 0;
  const lineConfidence = Math.min(1, Math.max(0, (colScore + rowScore) * 1.4));

  return {
    uMin: Math.max(0, Math.min(0.45, uMin)),
    uMax: Math.max(0.55, Math.min(1, uMax)),
    vMin: Math.max(0, Math.min(0.5, vMin)),
    vMax: Math.max(0.55, Math.min(1, vMax)),
    headerTrimmed,
    lineConfidence,
  };
}

/**
 * Automatically detects the 5x5 bingo numbers grid in a photo using classical
 * computer vision (adaptive thresholding, connected wireframe hull, 4-corner quad fit,
 * and 1D line projections to separate the B-I-N-G-O header). Runs 100% locally without AI.
 */
export async function detectBingoGridAuto(imageSrc: string): Promise<GridDetectionResult> {
  try {
    const img = await loadImageElement(imageSrc);
    const maxDim = 400;
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(60, Math.round(img.naturalWidth * scale));
    const h = Math.max(60, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      return {
        detected: false,
        quad: FALLBACK_QUAD,
        confidence: 0,
        headerTrimmed: false,
        reason: 'Canvas indisponível.',
      };
    }

    ctx.drawImage(img, 0, 0, w, h);
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const n = w * h;
    const gray = new Uint8ClampedArray(n);
    for (let i = 0; i < n; i++) {
      gray[i] = Math.round(0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]);
    }

    // Integral image for fast local adaptive thresholding
    const stride = w + 1;
    const integral = new Int32Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const gOff = y * w;
      const iOff = (y + 1) * stride;
      const prevOff = y * stride;
      for (let x = 0; x < w; x++) {
        rowSum += gray[gOff + x];
        integral[iOff + x + 1] = integral[prevOff + x + 1] + rowSum;
      }
    }

    const radius = Math.max(7, Math.round(Math.min(w, h) * 0.035));
    const rawMask = new Uint8Array(n);
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - radius);
      const y1 = Math.min(h - 1, y + radius);
      const rowOff = y * w;
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - radius);
        const x1 = Math.min(w - 1, x + radius);
        const area = (x1 - x0 + 1) * (y1 - y0 + 1);
        const sum =
          integral[(y1 + 1) * stride + (x1 + 1)] -
          integral[y0 * stride + (x1 + 1)] -
          integral[(y1 + 1) * stride + x0] +
          integral[y0 * stride + x0];
        const localMean = sum / area;
        if (gray[rowOff + x] < localMean - 11) {
          rawMask[rowOff + x] = 1;
        }
      }
    }

    // Light 3x3 dilation so thin grid lines stay connected into a single wireframe component
    const mask = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) {
      const off = y * w;
      for (let x = 1; x < w - 1; x++) {
        const idx = off + x;
        if (
          rawMask[idx] ||
          rawMask[idx - 1] ||
          rawMask[idx + 1] ||
          rawMask[idx - w] ||
          rawMask[idx + w]
        ) {
          mask[idx] = 1;
        }
      }
    }

    // Connected component search (4-neighbor BFS) to find the main grid wireframe
    const visited = new Uint8Array(n);
    const queue = new Int32Array(n);

    let bestCandidate: {
      quad: QuadCrop;
      score: number;
      bboxW: number;
      bboxH: number;
    } | null = null;

    for (let start = 0; start < n; start++) {
      if (!mask[start] || visited[start]) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      visited[start] = 1;

      let minX = w;
      let maxX = 0;
      let minY = h;
      let maxY = 0;
      let count = 0;
      const boundaryPts: Point2D[] = [];

      while (head < tail) {
        const cur = queue[head++];
        const cx = cur % w;
        const cy = (cur - cx) / w;
        count++;

        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        let isEdge = false;
        const neighbors = [
          cx > 0 ? cur - 1 : -1,
          cx + 1 < w ? cur + 1 : -1,
          cy > 0 ? cur - w : -1,
          cy + 1 < h ? cur + w : -1,
        ];
        for (let k = 0; k < 4; k++) {
          const nb = neighbors[k];
          if (nb < 0 || !mask[nb]) {
            isEdge = true;
          } else if (!visited[nb]) {
            visited[nb] = 1;
            queue[tail++] = nb;
          }
        }
        if (isEdge && (boundaryPts.length < 4000 || count % 3 === 0)) {
          boundaryPts.push({ x: cx / (w - 1), y: cy / (h - 1) });
        }
      }

      const bboxW = maxX - minX + 1;
      const bboxH = maxY - minY + 1;
      const wFrac = bboxW / w;
      const hFrac = bboxH / h;
      const fillRatio = count / (bboxW * bboxH);
      const aspect = bboxW / Math.max(1, bboxH);

      // Must look like a printed bingo table wireframe (not tiny text, not solid dark background)
      if (
        wFrac < 0.28 ||
        hFrac < 0.24 ||
        (wFrac > 0.98 && hFrac > 0.98) ||
        fillRatio < 0.04 ||
        fillRatio > 0.65 ||
        aspect < 0.48 ||
        aspect > 1.65
      ) {
        continue;
      }

      const hull = computeConvexHull(boundaryPts);
      const fitted = fitQuadToHull(hull);
      if (!fitted) continue;

      const area = quadArea(fitted);
      if (area < 0.1 || area > 0.96) continue;

      // Favor large, well-proportioned wireframe grids centered in the photo
      const centerX = (fitted.tl.x + fitted.tr.x + fitted.br.x + fitted.bl.x) / 4;
      const centerY = (fitted.tl.y + fitted.tr.y + fitted.br.y + fitted.bl.y) / 4;
      const centerBonus = 1 - Math.hypot(centerX - 0.5, centerY - 0.5) * 0.4;
      const score = area * centerBonus;

      if (!bestCandidate || score > bestCandidate.score) {
        bestCandidate = { quad: fitted, score, bboxW, bboxH };
      }
    }

    // If no wireframe component stood out, start with the full frame and let projection lines find the grid
    const initialQuad = bestCandidate ? bestCandidate.quad : rectToQuad({ x: 0.02, y: 0.02, width: 0.96, height: 0.96 });
    const approxW =
      (Math.hypot(
        (initialQuad.tr.x - initialQuad.tl.x) * img.naturalWidth,
        (initialQuad.tr.y - initialQuad.tl.y) * img.naturalHeight
      ) +
        Math.hypot(
          (initialQuad.br.x - initialQuad.bl.x) * img.naturalWidth,
          (initialQuad.br.y - initialQuad.bl.y) * img.naturalHeight
        )) /
      2;
    const approxH =
      (Math.hypot(
        (initialQuad.bl.x - initialQuad.tl.x) * img.naturalWidth,
        (initialQuad.bl.y - initialQuad.tl.y) * img.naturalHeight
      ) +
        Math.hypot(
          (initialQuad.br.x - initialQuad.tr.x) * img.naturalWidth,
          (initialQuad.br.y - initialQuad.tr.y) * img.naturalHeight
        )) /
      2;
    const quadAspect = approxW / Math.max(1, approxH);

    // Stage 2: Warp candidate quad to flat 300x300 and pinpoint the exact 5x5 numbers block (skipping B-I-N-G-O header!)
    const flatPreview = warpQuadToSquareCanvas(img, initialQuad, 300);
    const refined = refineRectifiedGridAndHeader(flatPreview, quadAspect);

    const H = computeUnitSquareToQuadHomography(initialQuad);
    const finalQuad: QuadCrop = {
      tl: projectUnitPoint(H, refined.uMin, refined.vMin),
      tr: projectUnitPoint(H, refined.uMax, refined.vMin),
      br: projectUnitPoint(H, refined.uMax, refined.vMax),
      bl: projectUnitPoint(H, refined.uMin, refined.vMax),
    };

    const finalArea = quadArea(finalQuad);
    const hasStrongSignal =
      finalArea >= 0.08 &&
      ((bestCandidate !== null && refined.lineConfidence >= 0.16) || refined.lineConfidence >= 0.32);

    if (!hasStrongSignal) {
      return {
        detected: false,
        quad: bestCandidate ? bestCandidate.quad : FALLBACK_QUAD,
        confidence: refined.lineConfidence,
        headerTrimmed: false,
        reason: 'Grade não identificada com segurança — ajuste os 4 cantos manualmente.',
      };
    }

    return {
      detected: true,
      quad: finalQuad,
      confidence: Math.min(0.99, Math.max(0.55, refined.lineConfidence)),
      headerTrimmed: refined.headerTrimmed,
      reason: refined.headerTrimmed
        ? 'Grade 5×5 detectada automaticamente (cabeçalho B-I-N-G-O separado).'
        : 'Grade 5×5 detectada automaticamente.',
    };
  } catch {
    return {
      detected: false,
      quad: FALLBACK_QUAD,
      confidence: 0,
      headerTrimmed: false,
      reason: 'Não foi possível detectar a grade automaticamente.',
    };
  }
}
