import type { CSSProperties } from 'react';
import { Flame, Pencil, Star, Trash2, Trophy } from 'lucide-react';
import type { BingoCard, CardEvaluation } from '../types/bingo';
import {
  BINGO_LETTERS,
  CARD_COLORS,
  cellKey,
  formatBingoNumber,
  isCellMarked,
} from '../utils/bingoLogic';

interface BingoCardViewProps {
  card: BingoCard;
  evaluation: CardEvaluation;
  calledSet: ReadonlySet<number>;
  latestNumber: number | null;
  onToggleNumber: (num: number) => void;
  onEdit: (card: BingoCard) => void;
  onDelete: (card: BingoCard) => void;
}

export function BingoCardView({
  card,
  evaluation,
  calledSet,
  latestNumber,
  onToggleNumber,
  onEdit,
  onDelete,
}: BingoCardViewProps) {
  const colorMeta = CARD_COLORS.find((c) => c.id === card.color) ?? CARD_COLORS[0];
  const accentStyle = { '--card-accent': colorMeta.hex } as CSSProperties;

  const statusKind = evaluation.isWinner
    ? 'winner'
    : evaluation.missingForWin.length > 0
      ? 'almost'
      : 'normal';

  return (
    <article
      className={`bingo-card ${evaluation.isWinner ? 'is-winner' : ''}`}
      style={accentStyle}
      aria-label={`Cartela ${card.name}`}
    >
      <div className="bingo-card-top">
        <div className="bingo-card-title-row">
          <span
            className="card-color-dot"
            style={{ backgroundColor: colorMeta.hex }}
            aria-hidden="true"
          />
          <h3 className="bingo-card-name">{card.name}</h3>
          <span className="card-inline-progress">
            {evaluation.markedCount}/{evaluation.totalNumbers}
          </span>
        </div>

        <div className="bingo-card-actions">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => onEdit(card)}
            title={`Editar números de ${card.name}`}
            aria-label={`Editar ${card.name}`}
          >
            <Pencil size={15} />
          </button>
          <button
            type="button"
            className="btn btn-danger-ghost btn-icon"
            onClick={() => onDelete(card)}
            title={`Remover ${card.name}`}
            aria-label={`Remover ${card.name}`}
          >
            <Trash2 size={15} />
          </button>
        </div>
      </div>

      <div className={`card-status-strip ${statusKind}`}>
        <span className="status-badge">
          {evaluation.isWinner ? (
            <>
              <Trophy size={14} />
              <span>BINGO! {evaluation.winningPatternNames.join(' + ')}</span>
            </>
          ) : evaluation.missingForWin.length > 0 ? (
            <>
              <Flame size={14} />
              <span>
                Por 1! Falta:{' '}
                {evaluation.missingForWin.slice(0, 3).map(formatBingoNumber).join(', ')}
                {evaluation.missingForWin.length > 3 ? ` +${evaluation.missingForWin.length - 3}` : ''}
              </span>
            </>
          ) : (
            <span>Em conferência</span>
          )}
        </span>

        <span className="status-progress">
          {evaluation.markedCount}/{evaluation.totalNumbers}
        </span>
      </div>

      <div className="bingo-grid-wrapper">
        <div className="bingo-letters-row" aria-hidden="true">
          {BINGO_LETTERS.map((letter) => (
            <div
              key={letter}
              className="bingo-letter-cell"
              style={{ backgroundColor: colorMeta.hex }}
            >
              {letter}
            </div>
          ))}
        </div>

        <div className="bingo-cells-grid" role="grid" aria-label={`Grade 5 por 5 de ${card.name}`}>
          {card.grid.map((rowValues, rowIdx) =>
            rowValues.map((value, colIdx) => {
              const key = cellKey(rowIdx, colIdx);
              const isFree = rowIdx === 2 && colIdx === 2;
              const marked = isCellMarked(card.grid, rowIdx, colIdx, calledSet);
              const isWinning = evaluation.winningCellKeys.has(key);
              const isAlmost = evaluation.almostWinCellKeys.has(key);
              const isLatest = !isFree && value !== null && value === latestNumber && marked;

              if (isFree) {
                return (
                  <div
                    key={key}
                    className={`bingo-cell bingo-cell-free is-marked ${isWinning ? 'is-winning' : ''}`}
                    role="gridcell"
                    aria-label="Espaço livre marcado"
                  >
                    <Star size={16} className="bingo-cell-num" fill="currentColor" />
                    <span className="bingo-cell-free-label">LIVRE</span>
                  </div>
                );
              }

              return (
                <button
                  key={key}
                  type="button"
                  role="gridcell"
                  className={`bingo-cell ${marked ? 'is-marked' : ''} ${
                    isWinning ? 'is-winning' : ''
                  } ${isAlmost ? 'is-almost' : ''} ${isLatest ? 'is-latest' : ''}`}
                  onClick={() => value !== null && onToggleNumber(value)}
                  disabled={value === null}
                  aria-pressed={marked}
                  aria-label={
                    value !== null
                      ? `${formatBingoNumber(value)}, ${marked ? 'marcado' : 'não marcado'}${
                          isAlmost ? ', falta este número para bater' : ''
                        }`
                      : 'Célula vazia'
                  }
                  title={
                    value !== null
                      ? `${formatBingoNumber(value)} — clique para ${marked ? 'desmarcar' : 'marcar'}`
                      : undefined
                  }
                >
                  <span className="bingo-cell-num">
                    {value !== null ? String(value).padStart(2, '0') : '–'}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      <div className="bingo-card-footer">
        <span>Toque em um número para marcar/desmarcar</span>
        <span>{Math.round(evaluation.bestPatternProgress * 100)}% do objetivo</span>
      </div>
    </article>
  );
}
