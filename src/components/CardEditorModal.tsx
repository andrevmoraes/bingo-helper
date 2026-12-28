import { useMemo, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Dices, X } from 'lucide-react';
import type { BingoCard, BingoCellValue, CardColor } from '../types/bingo';
import {
  BINGO_LETTERS,
  CARD_COLORS,
  COLUMN_RANGES,
  cellKey,
  createCardId,
  createEmptyGrid,
  generateRandomGrid,
  validateCardGrid,
} from '../utils/bingoLogic';

interface CardEditorModalProps {
  existingCard: BingoCard | null;
  nextCardNumber: number;
  defaultColor: CardColor;
  onSave: (card: BingoCard) => void;
  onClose: () => void;
}

export function CardEditorModal({
  existingCard,
  nextCardNumber,
  defaultColor,
  onSave,
  onClose,
}: CardEditorModalProps) {
  const [name, setName] = useState(existingCard?.name ?? `Cartela #${nextCardNumber}`);
  const [color, setColor] = useState<CardColor>(existingCard?.color ?? defaultColor);
  const [grid, setGrid] = useState<BingoCellValue[][]>(() =>
    existingCard
      ? existingCard.grid.map((r) => [...r])
      : createEmptyGrid()
  );

  const validation = useMemo(() => validateCardGrid(grid), [grid]);

  const handleCellChange = (row: number, col: number, raw: string) => {
    const digits = raw.replace(/\D/g, '').slice(0, 2);
    const val = digits ? parseInt(digits, 10) : null;
    setGrid((prev) =>
      prev.map((r, rIdx) =>
        rIdx === row ? r.map((v, cIdx) => (cIdx === col ? val : v)) : r
      )
    );
  };

  const handleSubmit = () => {
    if (!validation.isValid) return;
    const saved: BingoCard = {
      id: existingCard?.id ?? createCardId(),
      name: name.trim() || `Cartela #${nextCardNumber}`,
      color,
      grid: grid.map((r, rIdx) => r.map((v, cIdx) => (rIdx === 2 && cIdx === 2 ? null : v))),
      createdAt: existingCard?.createdAt ?? Date.now(),
    };
    onSave(saved);
  };

  return (
    <div
      className="modal-backdrop modal-backdrop-mobile-sheet"
      role="dialog"
      aria-modal="true"
      aria-labelledby="editor-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog modal-mobile-sheet">
        <div className="modal-header">
          <div>
            <h2 id="editor-modal-title">
              {existingCard ? `Editar ${existingCard.name}` : 'Nova Cartela Manual'}
            </h2>
            <p className="modal-subtitle">
              Preencha os 24 números conforme a faixa de cada coluna B-I-N-G-O.
            </p>
          </div>
          <button
            id="btn-close-editor"
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="Fechar editor"
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <div className="editor-meta-row">
            <div>
              <label htmlFor="editor-card-name" className="field-label">
                Nome da Cartela
              </label>
              <input
                id="editor-card-name"
                type="text"
                className="text-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex: Cartela #1"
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
                    className={`color-swatch ${color === c.id ? 'selected' : ''}`}
                    style={{ backgroundColor: c.hex }}
                    onClick={() => setColor(c.id)}
                    title={c.label}
                    aria-label={`Cor ${c.label}`}
                    aria-pressed={color === c.id}
                  />
                ))}
              </div>
            </div>
          </div>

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

                const err = validation.errorMap.get(key);
                const showError = Boolean(err && (err.reason !== 'empty' || value !== null));

                return (
                  <input
                    key={key}
                    id={`editor-cell-${rIdx}-${cIdx}`}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    maxLength={2}
                    placeholder={`${COLUMN_RANGES[cIdx][0]}`}
                    className={`review-cell-input ${showError ? 'has-error' : ''}`}
                    value={value !== null ? String(value) : ''}
                    onChange={(e) => handleCellChange(rIdx, cIdx, e.target.value)}
                    title={err?.message}
                    aria-label={`Linha ${rIdx + 1}, coluna ${BINGO_LETTERS[cIdx]}`}
                  />
                );
              })
            )}
          </div>

          {validation.isValid ? (
            <div className="validation-summary ok">
              <CheckCircle2 size={17} />
              <span>Todos os 24 números estão válidos!</span>
            </div>
          ) : (
            <div className="validation-summary warn">
              <AlertTriangle size={17} />
              <span>
                {validation.errors[0]?.message ?? 'Preencha todos os 24 números válidos.'}
              </span>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            id="btn-fill-random"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setGrid(generateRandomGrid())}
          >
            <Dices size={16} />
            <span>Gerar Aleatória</span>
          </button>

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-secondary" onClick={onClose}>
              Cancelar
            </button>
            <button
              id="btn-save-manual-card"
              type="button"
              className="btn btn-emerald"
              disabled={!validation.isValid}
              onClick={handleSubmit}
            >
              <Check size={18} />
              <span>{existingCard ? 'Salvar Alterações' : 'Adicionar Cartela'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
