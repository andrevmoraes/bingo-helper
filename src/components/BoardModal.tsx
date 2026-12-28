import { useMemo } from 'react';
import { X } from 'lucide-react';
import type { BingoCard } from '../types/bingo';
import { BINGO_LETTERS, COLUMN_RANGES, formatBingoNumber } from '../utils/bingoLogic';

interface BoardModalProps {
  cards: BingoCard[];
  calledSet: ReadonlySet<number>;
  onToggleNumber: (num: number) => void;
  onClose: () => void;
}

export function BoardModal({ cards, calledSet, onToggleNumber, onClose }: BoardModalProps) {
  const ownedNumbers = useMemo(() => {
    const set = new Set<number>();
    for (const card of cards) {
      for (const row of card.grid) {
        for (const val of row) {
          if (typeof val === 'number') set.add(val);
        }
      }
    }
    return set;
  }, [cards]);

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="board-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog modal-wide">
        <div className="modal-header">
          <div>
            <h2 id="board-modal-title">Tabela Completa (1 a 75)</h2>
            <p className="modal-subtitle">
              {calledSet.size} de 75 números cantados — clique em qualquer número para marcar ou desmarcar.
            </p>
          </div>
          <button
            id="btn-close-board"
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="Fechar tabela"
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <div className="board-legend">
            <span className="board-legend-item">
              <span className="legend-dot" style={{ background: 'var(--accent-vermilion)' }} />
              <span>Número sorteado</span>
            </span>
            <span className="board-legend-item">
              <span className="legend-dot" style={{ background: 'var(--accent-emerald)' }} />
              <span>Presente nas suas cartelas</span>
            </span>
          </div>

          <div className="board-columns">
            {BINGO_LETTERS.map((letter, colIdx) => {
              const [min, max] = COLUMN_RANGES[colIdx];
              const nums = Array.from({ length: max - min + 1 }, (_, i) => min + i);
              return (
                <div key={letter} className="board-col">
                  <div className="board-col-head">{letter}</div>
                  {nums.map((num) => {
                    const isCalled = calledSet.has(num);
                    const isOwned = ownedNumbers.has(num);
                    return (
                      <button
                        key={num}
                        type="button"
                        className={`board-num-btn ${isCalled ? 'called' : ''} ${isOwned ? 'owned' : ''}`}
                        onClick={() => onToggleNumber(num)}
                        aria-pressed={isCalled}
                        aria-label={`${formatBingoNumber(num)}${isCalled ? ', sorteado' : ''}${
                          isOwned ? ', presente na sua cartela' : ''
                        }`}
                      >
                        {String(num).padStart(2, '0')}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>

        <div className="modal-footer">
          <span className="cards-meta">
            Os pontos verdes indicam números que existem em pelo menos uma cartela sua.
          </span>
          <button type="button" className="btn btn-dark" onClick={onClose}>
            Concluir
          </button>
        </div>
      </div>
    </div>
  );
}
