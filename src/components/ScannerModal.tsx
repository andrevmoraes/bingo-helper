import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  CheckCircle2,
  ImagePlus,
  RotateCcw,
  RotateCw,
  ScanLine,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import type {
  BingoCard,
  BingoCellValue,
  CardColor,
  CropRect,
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
  generateSampleBingoCardImage,
  normalizeImageDataUrl,
  readFileAsDataUrl,
  rotateImageDataUrl,
} from '../utils/imageProcessing';
import { scanBingoCardImage } from '../utils/ocrScanner';

type ScannerStep = 'capture' | 'crop' | 'review';
type CaptureMode = 'upload' | 'camera';
type DragHandle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

interface ScannerModalProps {
  nextCardNumber: number;
  defaultColor: CardColor;
  onSaveCard: (card: BingoCard) => void;
  onClose: () => void;
}

const DEFAULT_CROP: CropRect = {
  x: 0.1,
  y: 0.22,
  width: 0.8,
  height: 0.66,
};

const MIN_CROP_SIZE = 0.18;

export function ScannerModal({
  nextCardNumber,
  defaultColor,
  onSaveCard,
  onClose,
}: ScannerModalProps) {
  const [step, setStep] = useState<ScannerStep>('capture');
  const [captureMode, setCaptureMode] = useState<CaptureMode>('upload');
  const [imageSrc, setImageSrc] = useState<string | null>(null);
  const [crop, setCrop] = useState<CropRect>(DEFAULT_CROP);
  const [marginRatio, setMarginRatio] = useState(0.12);

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);

  // OCR state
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
    startCrop: CropRect;
    boxWidth: number;
    boxHeight: number;
  } | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (step !== 'capture' || captureMode !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;

    const initCamera = async () => {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        if (!cancelled) {
          setCameraReady(false);
          setCameraError(
            'Seu navegador não liberou acesso direto à câmera. Use a aba "Foto / Galeria" para tirar foto ou enviar imagem.'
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
            'Não foi possível abrir a câmera (permissão negada ou câmera indisponível). Use a aba "Foto / Galeria".'
          );
        }
      }
    };

    void initCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [step, captureMode, stopCamera]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      stopCamera();
    };
  }, [stopCamera]);

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanError(null);

    try {
      const rawUrl = await readFileAsDataUrl(file);
      const normalized = await normalizeImageDataUrl(rawUrl, 1600);
      setImageSrc(normalized);
      setCrop(DEFAULT_CROP);
      setStep('crop');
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

    const normalized = await normalizeImageDataUrl(dataUrl, 1600);
    setImageSrc(normalized);
    setCrop({ x: 0.14, y: 0.14, width: 0.72, height: 0.72 });
    setStep('crop');
  };

  const handleUseSampleCard = () => {
    stopCamera();
    setScanError(null);
    const sample = generateSampleBingoCardImage();
    setImageSrc(sample.dataUrl);
    setCrop(sample.suggestedCrop);
    setStep('crop');
  };

  const handleRotate = async (degrees: 90 | -90) => {
    if (!imageSrc || isScanning) return;
    const rotated = await rotateImageDataUrl(imageSrc, degrees);
    setImageSrc(rotated);
  };

  // Interactive cropper pointer handlers
  const handleCropPointerDown = (handle: DragHandle) => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const box = cropBoxRef.current;
    if (!box || isScanning) return;

    const rect = box.getBoundingClientRect();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    dragStateRef.current = {
      handle,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCrop: { ...crop },
      boxWidth: rect.width,
      boxHeight: rect.height,
    };
  };

  const handleCropPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag || drag.boxWidth <= 0 || drag.boxHeight <= 0) return;

    const dx = (e.clientX - drag.startClientX) / drag.boxWidth;
    const dy = (e.clientY - drag.startClientY) / drag.boxHeight;
    const s = drag.startCrop;

    let next: CropRect = { ...s };

    if (drag.handle === 'move') {
      next.x = Math.min(1 - s.width, Math.max(0, s.x + dx));
      next.y = Math.min(1 - s.height, Math.max(0, s.y + dy));
    } else {
      let left = s.x;
      let top = s.y;
      let right = s.x + s.width;
      let bottom = s.y + s.height;

      if (drag.handle === 'nw' || drag.handle === 'sw') {
        left = Math.min(right - MIN_CROP_SIZE, Math.max(0, s.x + dx));
      }
      if (drag.handle === 'ne' || drag.handle === 'se') {
        right = Math.max(left + MIN_CROP_SIZE, Math.min(1, s.x + s.width + dx));
      }
      if (drag.handle === 'nw' || drag.handle === 'ne') {
        top = Math.min(bottom - MIN_CROP_SIZE, Math.max(0, s.y + dy));
      }
      if (drag.handle === 'sw' || drag.handle === 'se') {
        bottom = Math.max(top + MIN_CROP_SIZE, Math.min(1, s.y + s.height + dy));
      }

      next = {
        x: left,
        y: top,
        width: right - left,
        height: bottom - top,
      };
    }

    setCrop(next);
  };

  const handleCropPointerUp = () => {
    dragStateRef.current = null;
  };

  const handleRunOcr = async () => {
    if (!imageSrc || isScanning) return;
    setScanError(null);
    setIsScanning(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const results = await scanBingoCardImage(imageSrc, crop, {
        marginRatio,
        onProgress: setScanProgress,
        signal: controller.signal,
      });

      const nextGrid: BingoCellValue[][] = results.map((row, rIdx) =>
        row.map((cell, cIdx) => (rIdx === 2 && cIdx === 2 ? null : cell.value))
      );

      setScanResults(results);
      setGrid(nextGrid);

      // Focus first cell that needs review (or 0,0)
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
            : 'Não foi possível ler a imagem. Tente melhorar o enquadramento.'
        );
      }
    } finally {
      setIsScanning(false);
      abortControllerRef.current = null;
    }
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

    // Clear OCR amber flag once user manually edits that cell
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
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scanner-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isScanning) onClose();
      }}
    >
      <div className="modal-dialog modal-wide">
        <div className="modal-header">
          <div>
            <h2 id="scanner-modal-title">Escanear Cartela pela Foto</h2>
            <p className="modal-subtitle">
              Leitura 100% local no navegador com Tesseract.js — nenhuma foto é enviada para servidores.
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
          {/* Stepper */}
          <div className="scanner-steps" aria-label="Etapas do escaneamento">
            <div
              className={`scanner-step-item ${
                step === 'capture' ? 'active' : 'done'
              }`}
            >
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
              <span>Enquadrar 5×5</span>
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

          {/* STEP 1: CAPTURE */}
          {step === 'capture' && (
            <div>
              <div className="capture-tabs" role="tablist">
                <button
                  id="tab-capture-upload"
                  type="button"
                  role="tab"
                  aria-selected={captureMode === 'upload'}
                  className={`capture-tab ${captureMode === 'upload' ? 'active' : ''}`}
                  onClick={() => setCaptureMode('upload')}
                >
                  <Upload size={17} />
                  <span>Foto / Galeria</span>
                </button>
                <button
                  id="tab-capture-camera"
                  type="button"
                  role="tab"
                  aria-selected={captureMode === 'camera'}
                  className={`capture-tab ${captureMode === 'camera' ? 'active' : ''}`}
                  onClick={() => setCaptureMode('camera')}
                >
                  <Camera size={17} />
                  <span>Câmera ao Vivo</span>
                </button>
              </div>

              {captureMode === 'upload' ? (
                <div className="upload-dropzone">
                  <div className="upload-dropzone-icon">
                    <ImagePlus size={28} />
                  </div>
                  <h3>Envie ou tire foto da cartela</h3>
                  <p>
                    No celular, o botão abaixo abre a câmera traseira ou a galeria. Tente fotografar
                    de cima, bem iluminada e com os números nítidos.
                  </p>

                  <label htmlFor="input-bingo-photo" className="btn btn-primary btn-lg">
                    <Camera size={19} />
                    <span>Escolher ou Tirar Foto</span>
                  </label>
                  <input
                    id="input-bingo-photo"
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileSelected}
                    style={{ display: 'none' }}
                  />
                </div>
              ) : (
                <div>
                  {cameraError ? (
                    <div className="error-alert">{cameraError}</div>
                  ) : (
                    <>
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
                      <div className="camera-controls">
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
                      </div>
                    </>
                  )}
                </div>
              )}

              <div className="sample-test-bar">
                <span>Quer testar o leitor OCR agora mesmo sem uma cartela física?</span>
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
            </div>
          )}

          {/* STEP 2: INTERACTIVE 5x5 GRID CROPPER */}
          {step === 'crop' && imageSrc && (
            <div>
              <p className="cropper-tip">
                Arraste os <strong>4 cantos amarelos</strong> para encaixar a grade 5×5{' '}
                <strong>apenas sobre os números</strong> (deixe o cabeçalho B-I-N-G-O de fora).
              </p>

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

                  <div
                    className="cropper-selection"
                    style={{
                      left: `${crop.x * 100}%`,
                      top: `${crop.y * 100}%`,
                      width: `${crop.width * 100}%`,
                      height: `${crop.height * 100}%`,
                    }}
                    onPointerDown={handleCropPointerDown('move')}
                  >
                    <div className="cropper-grid-lines" aria-hidden="true">
                      {Array.from({ length: 25 }).map((_, idx) => (
                        <div key={idx} className="cropper-grid-cell">
                          {idx === 12 ? '★' : ''}
                        </div>
                      ))}
                    </div>

                    <div
                      className="cropper-handle nw"
                      onPointerDown={handleCropPointerDown('nw')}
                      aria-label="Ajustar canto superior esquerdo"
                    />
                    <div
                      className="cropper-handle ne"
                      onPointerDown={handleCropPointerDown('ne')}
                      aria-label="Ajustar canto superior direito"
                    />
                    <div
                      className="cropper-handle sw"
                      onPointerDown={handleCropPointerDown('sw')}
                      aria-label="Ajustar canto inferior esquerdo"
                    />
                    <div
                      className="cropper-handle se"
                      onPointerDown={handleCropPointerDown('se')}
                      aria-label="Ajustar canto inferior direito"
                    />
                  </div>
                </div>
              </div>

              <div className="cropper-tools">
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleRotate(-90)}
                    disabled={isScanning}
                  >
                    <RotateCcw size={15} />
                    <span>Girar Esq.</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleRotate(90)}
                    disabled={isScanning}
                  >
                    <RotateCw size={15} />
                    <span>Girar Dir.</span>
                  </button>
                </div>

                <label className="cropper-slider-group">
                  <span>Margem das bordas:</span>
                  <input
                    type="range"
                    min={6}
                    max={20}
                    value={Math.round(marginRatio * 100)}
                    onChange={(e) => setMarginRatio(Number(e.target.value) / 100)}
                    disabled={isScanning}
                  />
                  <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>
                    {Math.round(marginRatio * 100)}%
                  </span>
                </label>
              </div>

              {isScanning && scanProgress && (
                <div className="scan-progress-box" role="status" aria-live="polite">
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
            </div>
          )}

          {/* STEP 3: REVIEW & EDIT */}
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
                  <span className="field-label">Cor de identificação</span>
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
                <div>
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

                {/* Cell crop inspector */}
                <aside className="review-inspector" aria-label="Inspetor da célula selecionada">
                  <h4>
                    Célula {activeColLetter} (Linha {selectedCell.row + 1})
                  </h4>

                  {activeScanCell?.previewDataUrl && (
                    <img
                      src={activeScanCell.previewDataUrl}
                      alt={`Recorte da foto na coluna ${activeColLetter}, linha ${selectedCell.row + 1}`}
                      className="cell-crop-preview"
                    />
                  )}

                  <p className="inspector-hint">
                    Faixa válida desta coluna: <strong>{activeMin} a {activeMax}</strong>.
                    {activeScanCell && activeScanCell.confidence > 0 && (
                      <>
                        <br />
                        Confiança OCR: <strong>{activeScanCell.confidence}%</strong>
                      </>
                    )}
                  </p>

                  {activeValidationErr ? (
                    <div className="inspector-error">{activeValidationErr.message}</div>
                  ) : activeScanCell?.warning ? (
                    <div className="inspector-warning">{activeScanCell.warning}</div>
                  ) : (
                    <p className="inspector-hint">
                      Toque em qualquer célula à esquerda para comparar com o recorte original da foto.
                    </p>
                  )}
                </aside>
              </div>

              {validation.isValid ? (
                <div className={`validation-summary ${flaggedReviewCount > 0 ? 'warn' : 'ok'}`}>
                  {flaggedReviewCount > 0 ? (
                    <>
                      <AlertTriangle size={17} />
                      <span>
                        Todos os números estão em faixas válidas, mas {flaggedReviewCount}{' '}
                        {flaggedReviewCount === 1 ? 'célula tem' : 'células têm'} alerta amarelo — dê uma
                        conferida rápida antes de salvar.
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
              <span className="cards-meta">Suporta cartelas 5×5 tradicionais (1 a 75).</span>
              <button type="button" className="btn btn-secondary" onClick={onClose}>
                Cancelar
              </button>
            </>
          )}

          {step === 'crop' && (
            <>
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
              <button
                id="btn-start-ocr-scan"
                type="button"
                className="btn btn-primary"
                onClick={handleRunOcr}
                disabled={isScanning}
              >
                <ScanLine size={18} />
                <span>{isScanning ? 'Lendo cartela...' : 'Escanear 24 Números'}</span>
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
                Voltar ao Recorte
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
