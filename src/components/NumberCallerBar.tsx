import { useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Grid3x3, RotateCcw, Undo2, X } from 'lucide-react';
import type { CallFeedback } from '../types/bingo';
import { formatBingoNumber, getLetterForNumber } from '../utils/bingoLogic';

interface NumberCallerBarProps {
  calledNumbers: number[];
  lastFeedback: CallFeedback | null;
  onCallNumber: (num: number) => void;
  onRemoveNumber: (num: number) => void;
  onOpenBoard: () => void;
  onResetRound: () => void;
}

export function NumberCallerBar({
  calledNumbers,
  lastFeedback,
  onCallNumber,
  onRemoveNumber,
  onOpenBoard,
  onResetRound,
}: NumberCallerBarProps) {
  const [inputValue, setInputValue] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const parsedNum = inputValue.trim() ? parseInt(inputValue.trim(), 10) : null;
  const previewLetter = parsedNum !== null ? getLetterForNumber(parsedNum) : null;
  const isOutOfRange =
    inputValue.trim().length > 0 && (parsedNum === null || Number.isNaN(parsedNum) || parsedNum < 1 || parsedNum > 75);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (parsedNum === null || Number.isNaN(parsedNum) || parsedNum < 1 || parsedNum > 75) {
      setInputError('Digite um número válido entre 1 e 75.');
      inputRef.current?.focus();
      return;
    }

    setInputError(null);
    onCallNumber(parsedNum);
    setInputValue('');
    inputRef.current?.focus();
  };

  const recentCalled = [...calledNumbers].reverse().slice(0, 14);

  return (
    <section className="caller-panel" aria-label="Registro de números sorteados">
      <div className="caller-top-row">
        <form className="caller-form" onSubmit={handleSubmit} noValidate>
          <div className="caller-input-wrap">
            <input
              ref={inputRef}
              id="input-called-number"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={2}
              autoComplete="off"
              className="caller-input"
              placeholder="Digite o número falado (1 a 75)..."
              value={inputValue}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                setInputValue(digits);
                if (inputError) setInputError(null);
              }}
              aria-label="Número sorteado no bingo"
            />
            {previewLetter && parsedNum !== null && (
              <span className="caller-preview-pill" aria-hidden="true">
                {formatBingoNumber(parsedNum)}
              </span>
            )}
            {isOutOfRange && (
              <span className="caller-preview-pill invalid" aria-hidden="true">
                1–75
              </span>
            )}
          </div>

          <button id="btn-submit-number" type="submit" className="btn btn-dark caller-submit-btn">
            Marcar
          </button>
        </form>

        <div className="caller-secondary-controls">
          <button
            id="btn-open-board"
            type="button"
            className="btn btn-secondary"
            onClick={onOpenBoard}
          >
            <Grid3x3 size={18} />
            <span>Tabela 1–75 ({calledNumbers.length})</span>
          </button>

          {calledNumbers.length > 0 && (
            <button
              id="btn-reset-round"
              type="button"
              className="btn btn-secondary"
              onClick={onResetRound}
              title="Limpa apenas os números cantados e mantém suas cartelas"
            >
              <RotateCcw size={17} />
              <span>Nova Rodada</span>
            </button>
          )}
        </div>
      </div>

      {inputError && (
        <div className="error-alert" role="alert" style={{ marginTop: 12, marginBottom: 0 }}>
          {inputError}
        </div>
      )}

      {lastFeedback && (
        <div
          id="call-feedback-banner"
          className={`feedback-strip ${
            lastFeedback.action === 'removed'
              ? 'removed'
              : lastFeedback.matchedCards.length > 0
                ? 'hit'
                : 'miss'
          }`}
          role="status"
          aria-live="polite"
        >
          <div className="feedback-strip-main">
            <span className="feedback-ball">{formatBingoNumber(lastFeedback.number)}</span>
            {lastFeedback.action === 'removed' ? (
              <span>Número desmarcado de todas as cartelas.</span>
            ) : lastFeedback.matchedCards.length > 0 ? (
              <span>
                <CheckCircle2
                  size={16}
                  style={{ display: 'inline', verticalAlign: '-3px', marginRight: 5 }}
                />
                {lastFeedback.alreadyCalled ? 'Já estava marcado' : 'Você tem! Marcado'} em{' '}
                <strong>
                  {lastFeedback.matchedCards.map((c) => c.name).join(', ')}
                </strong>
                .
              </span>
            ) : (
              <span>
                {lastFeedback.alreadyCalled
                  ? 'Este número já foi cantado antes — nenhuma cartela possui.'
                  : 'Registrado no histórico — nenhuma das suas cartelas tem este número.'}
              </span>
            )}
          </div>

          {lastFeedback.action === 'added' && (
            <button
              id="btn-undo-last-call"
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onRemoveNumber(lastFeedback.number)}
            >
              <Undo2 size={15} />
              <span>Desfazer</span>
            </button>
          )}
        </div>
      )}

      {recentCalled.length > 0 && (
        <div className="recent-row">
          <span className="recent-label">Últimos ({calledNumbers.length}):</span>
          <div className="recent-pills" aria-label="Últimos números sorteados">
            {recentCalled.map((num) => (
              <button
                key={num}
                type="button"
                className="called-pill"
                onClick={() => onRemoveNumber(num)}
                title={`Clique para desmarcar ${formatBingoNumber(num)}`}
              >
                <span>{formatBingoNumber(num)}</span>
                <span className="called-pill-x" aria-hidden="true">
                  <X size={12} />
                </span>
              </button>
            ))}
            {calledNumbers.length > recentCalled.length && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onOpenBoard}
              >
                +{calledNumbers.length - recentCalled.length} ver todos
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
