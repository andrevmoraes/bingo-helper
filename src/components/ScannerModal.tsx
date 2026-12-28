import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  FolderOpen,
  Maximize2,
  RotateCcw,
  RotateCw,
  ScanLine,
  Sparkles,
  Video,
  Wand2,
  X,
} from 'lucide-react';
import type {
  BingoCard,
  BingoCellValue,
  CardColor,
  Point2D,
  QuadCrop,
  ScanCellResult,
  ScanProgress,
} from '../types/bingo';
import {
  BINGO_LETTERS,
  CARD_COLORS,
  COLUMN_RANGES,
  cellKey,
  createCardId,
  validateCardGrid,
} from '../utils/bingoLogic';
import {
  computeUnitSquareToQuadHomography,
  generateSampleBingoCardImage,
  normalizeImageDataUrl,
  projectUnitPoint,
  readFileAsDataUrl,
  rectToQuad,
  rotateImageDataUrl,
} from '../utils/imageProcessing';
import { detectBingoGridAuto } from '../utils/gridDetector';
import { scanBingoCardImage } from '../utils/ocrScanner';

type ScannerStep = 'capture' | 'crop' | 'review';
type CornerKey = 'tl' | 'tr' | 'br' | 'bl';
type DragHandle = 'move' | CornerKey;

interface ScannerModalProps {
  nextCardNumber: number;
  defaultColor: CardColor;
  onSaveCard: (card: BingoCard) => void;
  onClose: () => void;
}

const DEFAULT_QUAD: QuadCrop = rectToQuad({
  x: 0.1,
  y: 0.22,
  width: 0.8,
  height: 0.66,
});

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

function isConvexQuad(q: QuadCrop): boolean {
  const pts: Point2D[] = [q.tl, q.tr, q.br, q.bl];
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % 4];
    const c = pts[(i + 2) % 4];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(cross) < 1e-4) return false;
    const curSign = cross > 0 ? 1 : -1;
    if (sign === 0) sign = curSign;
    else if (sign !== curSign) return false;
  }
  return true;
}

export function ScannerModal({
  nextCardNumber,
  defaultColor,
  onSaveCard,
  onClose,
}: ScannerModalProps) {
  const [step, setStep] = useState<ScannerStep>('capture');
  const [liveCameraOpen, setLiveCameraOpen] = useState(false);
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [quad, setQuad] = useState<QuadCrop>(DEFAULT_QUAD);
  const [marginRatio, setMarginRatio] = useState(0.12);

  // Live camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);

  // OCR & auto-detection state
  const [isDetecting, setIsDetecting] = useState(false);
  const [detectionNote, setDetectionNote] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState<ScanProgress | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Review state
  const [scanResults, setScanResults] = useState<ScanCellResult[][] | null>(null);
  const [grid, setGrid] = useState<BingoCellValue[][]>(() =>
    Array.from({ length: 5 }, () => Array.from({ length: 5 }, () => null))
  );
  const [selectedCell, setSelectedCell] = useState<{ row: number; col: number }>({
    row: 0,
    col: 0,
  });
  const [cardName, setCardName] = useState(`Cartela #${nextCardNumber}`);
  const [cardColor, setCardColor] = useState<CardColor>(defaultColor);

  // Cropper drag tracking
  const cropBoxRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    handle: DragHandle;
    startClientX: number;
    startClientY: number;
    startQuad: QuadCrop;
    boxWidth: number;
    boxHeight: number;
  } | null>(null);

  // Lock background page scroll while modal is open so mobile scroll targets modal body cleanly
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (step !== 'capture' || !liveCameraOpen) {
      stopCamera();
      return;
    }

    let cancelled = false;

    const initCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!cancelled) {
          setCameraReady(false);
          setCameraError(
            'Seu navegador não liberou câmera ao vivo. Use "Tirar Foto" ou "Escolher da Galeria".'
          );
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1600 },
            height: { ideal: 1200 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
          if (!cancelled) {
            setCameraError(null);
            setCameraReady(true);
          }
        }
      } catch {
        if (!cancelled) {
          setCameraReady(false);
          setCameraError(
            'Não foi possível abrir a câmera ao vivo (permissão negada ou indisponível). Use "Tirar Foto" ou "Escolher da Galeria".'
          );
        }
      }
    };

    void initCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [step, liveCameraOpen, stopCamera]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      stopCamera();
    };
  }, [stopCamera]);

  const runOcrWithQuad = useCallback(
    async (src: string, targetQuad: QuadCrop) => {
      abortControllerRef.current?.abort();
      setScanError(null);
      setIsScanning(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const results = await scanBingoCardImage(src, targetQuad, {
          marginRatio,
          onProgress: setScanProgress,
          signal: controller.signal,
        });

        const nextGrid: BingoCellValue[][] = results.map((row, rIdx) =>
          row.map((cell, cIdx) => (rIdx === 2 && cIdx === 2 ? null : cell.value))
        );

        setScanResults(results);
        setGrid(nextGrid);

        let firstFlagged = { row: 0, col: 0 };
        outer: for (let r = 0; r < 5; r++) {
          for (let c = 0; c < 5; c++) {
            if (r === 2 && c === 2) continue;
            if (results[r][c].needsReview) {
              firstFlagged = { row: r, col: c };
              break outer;
            }
          }
        }
        setSelectedCell(firstFlagged);
        setStep('review');
      } catch (err) {
        if (!(err instanceof DOMException && err.name === 'AbortError')) {
          setScanError(
            err instanceof Error
              ? `Erro no OCR: ${err.message}`
              : 'Não foi possível ler a imagem. Tente ajustar os 4 cantos.'
          );
        }
      } finally {
        setIsScanning(false);
        abortControllerRef.current = null;
      }
    },
    [marginRatio]
  );

  const processCapturedImage = useCallback(
    async (normalizedUrl: string, autoStartScan = true) => {
      setImageSrc(normalizedUrl);
      setStep('crop');
      setScanError(null);
      setIsDetecting(true);
      setDetectionNote('Detectando grade 5×5 e separando cabeçalho B-I-N-G-O...');

      const detection = await detectBingoGridAuto(normalizedUrl);
      setIsDetecting(false);
      setQuad(detection.quad);
      setDetectionNote(detection.reason);

      if (autoStartScan && detection.detected) {
        void runOcrWithQuad(normalizedUrl, detection.quad);
      }
    },
    [runOcrWithQuad]
  );

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanError(null);
    setLiveCameraOpen(false);

    try {
      const rawUrl = await readFileAsDataUrl(file);
      const normalized = await normalizeImageDataUrl(rawUrl, 1600);
      await processCapturedImage(normalized, true);
    } catch (err) {
      setScanError(err instanceof Error ? err.message : 'Erro ao abrir imagem.');
    } finally {
      e.target.value = '';
    }
  };

  const handleCaptureFromCamera = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    stopCamera();
    setLiveCameraOpen(false);

    const normalized = await normalizeImageDataUrl(dataUrl, 1600);
    await processCapturedImage(normalized, true);
  };

  const handleUseSampleCard = async () => {
    stopCamera();
    setLiveCameraOpen(false);
    setScanError(null);
    const sample = generateSampleBingoCardImage();
    await processCapturedImage(sample.dataUrl, true);
  };

  const handleRotate = async (degrees: 90 | -90) => {
    if (!imageSrc || isScanning || isDetecting) return;
    const rotated = await rotateImageDataUrl(imageSrc, degrees);
    setImageSrc(rotated);
    setIsDetecting(true);
    setDetectionNote('Recalculando grade após rotação...');
    const detection = await detectBingoGridAuto(rotated);
    setIsDetecting(false);
    setQuad(detection.quad);
    setDetectionNote(detection.reason);
  };

  const handleRedetectGrid = async () => {
    if (!imageSrc || isScanning || isDetecting) return;
    setIsDetecting(true);
    setDetectionNote('Detectando grade 5×5...');
    const detection = await detectBingoGridAuto(imageSrc);
    setIsDetecting(false);
    setQuad(detection.quad);
    setDetectionNote(detection.reason);
  };

  // Interactive 4-corner perspective quad pointer handlers
  const handleCropPointerDown =
    (handle: DragHandle) => (e: ReactPointerEvent<HTMLElement | SVGPolygonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const box = cropBoxRef.current;
      if (!box || isScanning || isDetecting) return;

      const rect = box.getBoundingClientRect();
      (e.currentTarget as Element).setPointerCapture(e.pointerId);

      dragStateRef.current = {
        handle,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startQuad: {
          tl: { ...quad.tl },
          tr: { ...quad.tr },
          br: { ...quad.br },
          bl: { ...quad.bl },
        },
        boxWidth: rect.width,
        boxHeight: rect.height,
      };
    };

  const handleCropPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.boxWidth <= 0 || drag.boxHeight <= 0) return;

    const dx = (e.clientX - drag.startClientX) / drag.boxWidth;
    const dy = (e.clientY - drag.startClientY) / drag.boxHeight;
    const s = drag.startQuad;

    if (drag.handle === 'move') {
      const xs = [s.tl.x, s.tr.x, s.br.x, s.bl.x];
      const ys = [s.tl.y, s.tr.y, s.br.y, s.bl.y];
      const minDx = -Math.min(...xs);
      const maxDx = 1 - Math.max(...xs);
      const minDy = -Math.min(...ys);
      const maxDy = 1 - Math.max(...ys);
      const cdx = Math.min(maxDx, Math.max(minDx, dx));
      const cdy = Math.min(maxDy, Math.max(minDy, dy));

      setQuad({
        tl: { x: s.tl.x + cdx, y: s.tl.y + cdy },
        tr: { x: s.tr.x + cdx, y: s.tr.y + cdy },
        br: { x: s.br.x + cdx, y: s.br.y + cdy },
        bl: { x: s.bl.x + cdx, y: s.bl.y + cdy },
      });
      return;
    }

    const corner = drag.handle;
    const candidate: QuadCrop = {
      tl: { ...s.tl },
      tr: { ...s.tr },
      br: { ...s.br },
      bl: { ...s.bl },
      [corner]: {
        x: clamp01(s[corner].x + dx),
        y: clamp01(s[corner].y + dy),
      },
    };

    if (isConvexQuad(candidate)) {
      setQuad(candidate);
    }
  };

  const handleCropPointerUp = () => {
    dragStateRef.current = null;
  };

  // Precompute projective 5x5 grid lines for the SVG overlay
  const projectedGrid = useMemo(() => {
    const H = computeUnitSquareToQuadHomography(quad);
    const lines: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (let i = 1; i <= 4; i++) {
      const t = i / 5;
      const vTop = projectUnitPoint(H, t, 0);
      const vBot = projectUnitPoint(H, t, 1);
      lines.push({ x1: vTop.x * 100, y1: vTop.y * 100, x2: vBot.x * 100, y2: vBot.y * 100 });

      const hLeft = projectUnitPoint(H, 0, t);
      const hRight = projectUnitPoint(H, 1, t);
      lines.push({ x1: hLeft.x * 100, y1: hLeft.y * 100, x2: hRight.x * 100, y2: hRight.y * 100 });
    }
    const center = projectUnitPoint(H, 0.5, 0.5);
    return { lines, center };
  }, [quad]);

  const handleRunOcr = async () => {
    if (!imageSrc || isScanning || isDetecting) return;
    await runOcrWithQuad(imageSrc, quad);
  };

  const validation = useMemo(() => validateCardGrid(grid), [grid]);

  const flaggedReviewCount = useMemo(() => {
    if (!scanResults) return 0;
    let count = 0;
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        if (r === 2 && c === 2) continue;
        if (scanResults[r][c].needsReview) count++;
      }
    }
    return count;
  }, [scanResults]);

  const handleCellEdit = (row: number, col: number, raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    const num = digits ? parseInt(digits, 10) : null;

    setGrid((prev) =>
      prev.map((r, rIdx) =>
        rIdx === row ? r.map((v, cIdx) => (cIdx === col ? num : v)) : r
      )
    );

    setScanResults((prev) => {
      if (!prev) return prev;
      return prev.map((r, rIdx) =>
        rIdx === row
          ? r.map((cell, cIdx) =>
              cIdx === col ? { ...cell, value: num, needsReview: false, warning: undefined } : cell
            )
          : r
      );
    });
  };

  const handleSave = () => {
    if (!validation.isValid) return;
    const card: BingoCard = {
      id: createCardId(),
      name: cardName.trim() || `Cartela #${nextCardNumber}`,
      color: cardColor,
      grid: grid.map((r, rIdx) => r.map((v, cIdx) => (rIdx === 2 && cIdx === 2 ? null : v))),
      createdAt: Date.now(),
    };
    onSaveCard(card);
  };

  const activeScanCell =
    scanResults && selectedCell ? scanResults[selectedCell.row]?.[selectedCell.col] : null;
  const activeValidationErr = validation.errorMap.get(
    cellKey(selectedCell.row, selectedCell.col)
  );
  const activeColLetter = BINGO_LETTERS[selectedCell.col];
  const [activeMin, activeMax] = COLUMN_RANGES[selectedCell.col];

  const progressPct =
    scanProgress && scanProgress.total > 0
      ? Math.round((scanProgress.current / scanProgress.total) * 100)
      : 0;

  return (
    <div
      className="modal-backdrop modal-backdrop-mobile-sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scanner-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isScanning) onClose();
      }}
    >
      <div className="modal-dialog modal-wide modal-mobile-sheet">
        <div className="modal-header">
          <div>
            <h2 id="scanner-modal-title">Escanear Cartela</h2>
            <p className="modal-subtitle">
              {step === 'capture' && 'Escolha como enviar a foto da cartela 5×5'}
              {step === 'crop' && 'Encaixe a grade amarela nos 25 quadrados'}
              {step === 'review' && 'Confira os números e toque para corrigir'}
            </p>
          </div>
          <button
            id="btn-close-scanner"
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => {
              abortControllerRef.current?.abort();
              onClose();
            }}
            aria-label="Fechar scanner"
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          {/* Compact Stepper */}
          <div className="scanner-steps" aria-label="Etapas do escaneamento">
            <div className={`scanner-step-item ${step === 'capture' ? 'active' : 'done'}`}>
              <span className="scanner-step-dot">
                {step === 'capture' ? '1' : <Check size={12} />}
              </span>
              <span>Foto</span>
            </div>
            <span className="scanner-step-sep" />
            <div
              className={`scanner-step-item ${
                step === 'crop' ? 'active' : step === 'review' ? 'done' : ''
              }`}
            >
              <span className="scanner-step-dot">
                {step === 'review' ? <Check size={12} /> : '2'}
              </span>
              <span>Enquadrar</span>
            </div>
            <span className="scanner-step-sep" />
            <div className={`scanner-step-item ${step === 'review' ? 'active' : ''}`}>
              <span className="scanner-step-dot">3</span>
              <span>Conferir</span>
            </div>
          </div>

          {scanError && (
            <div className="error-alert" role="alert">
              {scanError}
            </div>
          )}

          {/* STEP 1: CLEAR, SIMPLE CAPTURE OPTIONS */}
          {step === 'capture' && (
            <div className="capture-flow">
              {!liveCameraOpen ? (
                <>
                  <div className="capture-choice-grid">
                    <label htmlFor="input-bingo-camera" className="capture-choice-card primary">
                      <span className="capture-choice-icon">
                        <Camera size={24} />
                      </span>
                      <span className="capture-choice-text">
                        <strong>Tirar Foto Agora</strong>
                        <small>Abre a câmera do celular com foco nítido</small>
                      </span>
                    </label>
                    <input
                      id="input-bingo-camera"
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={handleFileSelected}
                      style={{ display: 'none' }}
                    />

                    <label htmlFor="input-bingo-gallery" className="capture-choice-card">
                      <span className="capture-choice-icon neutral">
                        <FolderOpen size={24} />
                      </span>
                      <span className="capture-choice-text">
                        <strong>Escolher da Galeria</strong>
                        <small>Selecione uma foto já tirada ou imagem salva</small>
                      </span>
                    </label>
                    <input
                      id="input-bingo-gallery"
                      type="file"
                      accept="image/*"
                      onChange={handleFileSelected}
                      style={{ display: 'none' }}
                    />
                  </div>

                  <div className="capture-secondary-row">
                    <button
                      id="tab-capture-camera"
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setCameraError(null);
                        setLiveCameraOpen(true);
                      }}
                    >
                      <Video size={16} />
                      <span>Câmera ao Vivo (com guia 5×5)</span>
                    </button>

                    <button
                      id="btn-use-sample-photo"
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={handleUseSampleCard}
                    >
                      <Sparkles size={15} />
                      <span>Usar Foto de Exemplo</span>
                    </button>
                  </div>

                  <p className="capture-photo-tips">
                    Dica: fotografe de cima, em local bem iluminado e sem sombras sobre os números.
                    O OCR roda 100% no seu aparelho.
                  </p>
                </>
              ) : (
                <div>
                  {cameraError ? (
                    <div className="error-alert">{cameraError}</div>
                  ) : (
                    <div className="camera-stage">
                      <video
                        ref={videoRef}
                        className="camera-video"
                        playsInline
                        muted
                        autoPlay
                      />
                      <div className="camera-guide-overlay" aria-hidden="true">
                        <div className="camera-guide-box">
                          {Array.from({ length: 25 }).map((_, i) => (
                            <span key={i} className="camera-guide-cell" />
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="camera-controls">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        stopCamera();
                        setLiveCameraOpen(false);
                      }}
                    >
                      Voltar
                    </button>
                    {!cameraError && (
                      <button
                        id="btn-capture-frame"
                        type="button"
                        className="btn btn-primary btn-lg"
                        disabled={!cameraReady}
                        onClick={handleCaptureFromCamera}
                      >
                        <Camera size={19} />
                        <span>Capturar Foto</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* STEP 2: FREE 4-CORNER PERSPECTIVE CROPPER */}
          {step === 'crop' && imageSrc && (
            <div>
              <p className="cropper-tip">
                {detectionNote ??
                  'Arraste cada bolinha amarela individualmente até os 4 cantos dos números (deixe o cabeçalho B-I-N-G-O fora).'}
              </p>

              {isScanning && scanProgress && (
                <div className="scan-progress-box" role="status" aria-live="polite" style={{ marginTop: 0, marginBottom: 12 }}>
                  <div className="scan-progress-head">
                    <span>{scanProgress.message}</span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{progressPct}%</span>
                  </div>
                  <div className="scan-progress-track">
                    <div
                      className="scan-progress-fill"
                      style={{
                        width: `${
                          scanProgress.phase === 'loading-worker' ? 12 : Math.max(6, progressPct)
                        }%`,
                      }}
                    />
                  </div>
                </div>
              )}

              <div className="cropper-stage-wrap">
                <div
                  ref={cropBoxRef}
                  className="cropper-canvas-box"
                  onPointerMove={handleCropPointerMove}
                  onPointerUp={handleCropPointerUp}
                  onPointerCancel={handleCropPointerUp}
                >
                  <img
                    src={imageSrc}
                    alt="Foto da cartela de bingo para recorte"
                    className="cropper-image"
                    draggable={false}
                  />

                  {/* SVG perspective quad mask + projective 5x5 grid lines */}
                  <svg
                    className="cropper-svg-overlay"
                    viewBox="0 0 100 100"
                    preserveAspectRatio="none"
                  >
                    <path
                      fillRule="evenodd"
                      fill="rgba(15, 20, 28, 0.54)"
                      d={`M 0 0 H 100 V 100 H 0 Z M ${quad.tl.x * 100} ${quad.tl.y * 100} L ${quad.tr.x * 100} ${quad.tr.y * 100} L ${quad.br.x * 100} ${quad.br.y * 100} L ${quad.bl.x * 100} ${quad.bl.y * 100} Z`}
                    />

                    {/* Draggable interior polygon to pan all 4 corners together */}
                    <polygon
                      className="cropper-quad-poly"
                      points={`${quad.tl.x * 100},${quad.tl.y * 100} ${quad.tr.x * 100},${quad.tr.y * 100} ${quad.br.x * 100},${quad.br.y * 100} ${quad.bl.x * 100},${quad.bl.y * 100}`}
                      fill="transparent"
                      stroke="#ffd166"
                      strokeWidth="2.5"
                      vectorEffect="non-scaling-stroke"
                      onPointerDown={handleCropPointerDown('move')}
                    />

                    {/* Live 5x5 perspective-warped internal grid lines */}
                    {projectedGrid.lines.map((line, idx) => (
                      <line
                        key={idx}
                        x1={line.x1}
                        y1={line.y1}
                        x2={line.x2}
                        y2={line.y2}
                        stroke="rgba(255, 209, 102, 0.78)"
                        strokeWidth="1.2"
                        vectorEffect="non-scaling-stroke"
                        pointerEvents="none"
                      />
                    ))}
                  </svg>

                  {/* Center FREE star indicator */}
                  <span
                    className="cropper-center-star"
                    style={{
                      left: `${projectedGrid.center.x * 100}%`,
                      top: `${projectedGrid.center.y * 100}%`,
                    }}
                    aria-hidden="true"
                  >
                    ★
                  </span>

                  {/* Four independent corner handles */}
                  {(
                    [
                      ['tl', 'Superior esquerdo'],
                      ['tr', 'Superior direito'],
                      ['br', 'Inferior direito'],
                      ['bl', 'Inferior esquerdo'],
                    ] as const
                  ).map(([key, label]) => (
                    <div
                      key={key}
                      className="cropper-handle"
                      style={{
                        left: `${quad[key].x * 100}%`,
                        top: `${quad[key].y * 100}%`,
                      }}
                      onPointerDown={handleCropPointerDown(key)}
                      aria-label={`Ajustar canto ${label}`}
                    />
                  ))}
                </div>
              </div>

              <div className="cropper-tools">
                <div className="cropper-btn-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleRedetectGrid}
                    disabled={isScanning || isDetecting}
                    title="Detectar grade 5x5 automaticamente"
                  >
                    <Wand2 size={14} />
                    <span>Auto</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleRotate(-90)}
                    disabled={isScanning || isDetecting}
                  >
                    <RotateCcw size={14} />
                    <span>Esq.</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleRotate(90)}
                    disabled={isScanning || isDetecting}
                  >
                    <RotateCw size={14} />
                    <span>Dir.</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setQuad(DEFAULT_QUAD)}
                    disabled={isScanning || isDetecting}
                    title="Resetar grade 5x5 para o centro"
                  >
                    <Maximize2 size={14} />
                    <span>Centro</span>
                  </button>
                </div>

                <label className="cropper-slider-group">
                  <span>Bordas:</span>
                  <input
                    type="range"
                    min={6}
                    max={20}
                    value={Math.round(marginRatio * 100)}
                    onChange={(e) => setMarginRatio(Number(e.target.value) / 100)}
                    disabled={isScanning || isDetecting}
                  />
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    {Math.round(marginRatio * 100)}%
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* STEP 3: REVIEW & EDIT WITH TOP/SIDE CELL PREVIEW */}
          {step === 'review' && (
            <div>
              <div className="editor-meta-row">
                <div>
                  <label htmlFor="scanner-card-name" className="field-label">
                    Nome da Cartela
                  </label>
                  <input
                    id="scanner-card-name"
                    type="text"
                    className="text-input"
                    value={cardName}
                    onChange={(e) => setCardName(e.target.value)}
                    placeholder="Ex: Cartela Azul, Cartela #1..."
                    maxLength={32}
                  />
                </div>

                <div>
                  <span className="field-label">Cor</span>
                  <div className="color-swatches">
                    {CARD_COLORS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        className={`color-swatch ${cardColor === c.id ? 'selected' : ''}`}
                        style={{ backgroundColor: c.hex }}
                        onClick={() => setCardColor(c.id)}
                        title={c.label}
                        aria-label={`Cor ${c.label}`}
                        aria-pressed={cardColor === c.id}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <div className="review-layout">
                {/* Cell crop inspector — placed first in DOM so on mobile it sits right above the grid */}
                <aside className="review-inspector" aria-label="Inspetor da célula selecionada">
                  <div className="review-inspector-header">
                    {activeScanCell?.previewDataUrl && (
                      <img
                        src={activeScanCell.previewDataUrl}
                        alt={`Recorte da foto na coluna ${activeColLetter}, linha ${selectedCell.row + 1}`}
                        className="cell-crop-preview"
                      />
                    )}
                    <div className="review-inspector-meta">
                      <h4>
                        Célula {activeColLetter} (Linha {selectedCell.row + 1})
                      </h4>
                      <p className="inspector-hint">
                        Faixa válida: <strong>{activeMin} a {activeMax}</strong>
                        {activeScanCell && activeScanCell.confidence > 0 && (
                          <>
                            {' • '}OCR: <strong>{activeScanCell.confidence}%</strong>
                          </>
                        )}
                      </p>
                    </div>
                  </div>

                  {activeValidationErr ? (
                    <div className="inspector-error">{activeValidationErr.message}</div>
                  ) : activeScanCell?.warning ? (
                    <div className="inspector-warning">{activeScanCell.warning}</div>
                  ) : (
                    <p className="inspector-hint inspector-desktop-note">
                      Toque em qualquer célula para conferir com a foto original.
                    </p>
                  )}
                </aside>

                <div className="review-grid-column">
                  <div className="review-grid-headers">
                    {BINGO_LETTERS.map((letter, idx) => (
                      <div key={letter} className="review-col-head">
                        {letter}
                        <span className="review-col-range">
                          {COLUMN_RANGES[idx][0]}–{COLUMN_RANGES[idx][1]}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="review-grid">
                    {grid.map((rowValues, rIdx) =>
                      rowValues.map((value, cIdx) => {
                        const key = cellKey(rIdx, cIdx);
                        if (rIdx === 2 && cIdx === 2) {
                          return (
                            <div key={key} className="review-cell-free">
                              <span>★</span>
                              <span>LIVRE</span>
                            </div>
                          );
                        }

                        const hasError = validation.errorMap.has(key);
                        const needsReview = Boolean(scanResults?.[rIdx]?.[cIdx]?.needsReview);

                        return (
                          <input
                            key={key}
                            id={`scan-cell-${rIdx}-${cIdx}`}
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            maxLength={2}
                            className={`review-cell-input ${
                              hasError ? 'has-error' : needsReview ? 'needs-review' : ''
                            }`}
                            value={value !== null ? String(value) : ''}
                            onFocus={() => setSelectedCell({ row: rIdx, col: cIdx })}
                            onClick={() => setSelectedCell({ row: rIdx, col: cIdx })}
                            onChange={(e) => handleCellEdit(rIdx, cIdx, e.target.value)}
                            aria-label={`Linha ${rIdx + 1}, coluna ${BINGO_LETTERS[cIdx]}`}
                          />
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              {validation.isValid ? (
                <div className={`validation-summary ${flaggedReviewCount > 0 ? 'warn' : 'ok'}`}>
                  {flaggedReviewCount > 0 ? (
                    <>
                      <AlertTriangle size={17} />
                      <span>
                        Números válidos, mas {flaggedReviewCount}{' '}
                        {flaggedReviewCount === 1 ? 'célula tem' : 'células têm'} alerta amarelo —
                        dê uma conferida rápida.
                      </span>
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={17} />
                      <span>Cartela completa e validada! Pronta para salvar.</span>
                    </>
                  )}
                </div>
              ) : (
                <div className="validation-summary err">
                  <AlertTriangle size={17} />
                  <span>
                    Corrija {validation.errors.length}{' '}
                    {validation.errors.length === 1 ? 'célula destacada' : 'células destacadas'} em
                    vermelho para salvar.
                  </span>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="modal-footer">
          {step === 'capture' && (
            <>
              <span className="cards-meta">Cartelas 5×5 tradicionais (1 a 75).</span>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancelar
              </button>
            </>
          )}

          {step === 'crop' && (
            <>
              {isScanning ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    abortControllerRef.current?.abort();
                    setIsScanning(false);
                    setDetectionNote('Leitura pausada — ajuste os 4 cantos amarelos e clique em Escanear.');
                  }}
                >
                  Ajustar 4 Cantos
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => {
                    abortControllerRef.current?.abort();
                    setIsScanning(false);
                    setStep('capture');
                  }}
                >
                  Trocar Foto
                </button>
              )}
              <button
                id="btn-start-ocr-scan"
                type="button"
                className="btn btn-primary"
                onClick={handleRunOcr}
                disabled={isScanning || isDetecting}
              >
                <ScanLine size={18} />
                <span>
                  {isDetecting
                    ? 'Detectando grade...'
                    : isScanning
                      ? 'Lendo cartela...'
                      : 'Escanear 24 Números'}
                </span>
              </button>
            </>
          )}

          {step === 'review' && (
            <>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setStep('crop')}
              >
                Ajustar Recorte
              </button>
              <button
                id="btn-save-scanned-card"
                type="button"
                className="btn btn-emerald"
                disabled={!validation.isValid}
                onClick={handleSave}
              >
                <Check size={18} />
                <span>Salvar Cartela</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
