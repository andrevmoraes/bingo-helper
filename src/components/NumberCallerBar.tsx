import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Delete,
  Grid3x3,
  Keyboard,
  Mic,
  MicOff,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import type { BingoCard, CallFeedback } from '../types/bingo';
import type { KeypadSide, VoiceMode } from '../utils/storage';
import {
  findCardsContainingNumber,
  formatBingoNumber,
  getLetterForNumber,
} from '../utils/bingoLogic';
import { useVoiceBingo } from '../hooks/useVoiceBingo';

interface NumberCallerBarProps {
  cards: BingoCard[];
  calledNumbers: number[];
  calledSet: ReadonlySet<number>;
  lastFeedback: CallFeedback | null;
  keyboardActive: boolean;
  keypadSide: KeypadSide;
  voiceMode: VoiceMode;
  onToggleKeypadSide: () => void;
  onChangeVoiceMode: (mode: VoiceMode) => void;
  onCallNumber: (num: number) => void;
  onRemoveNumber: (num: number) => void;
  onOpenBoard: () => void;
  onResetRound: () => void;
}

const MOBILE_ROW_1 = ['1', '2', '3', '4', '5'] as const;
const MOBILE_ROW_2 = ['6', '7', '8', '9', '0'] as const;
const DESKTOP_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

export function NumberCallerBar({
  cards,
  calledNumbers,
  calledSet,
  lastFeedback,
  keyboardActive,
  keypadSide,
  voiceMode,
  onToggleKeypadSide,
  onChangeVoiceMode,
  onCallNumber,
  onRemoveNumber,
  onOpenBoard,
  onResetRound,
}: NumberCallerBarProps) {
  const [digits, setDigits] = useState('');
  const [inputError, setInputError] = useState<string | null>(null);
  const [keypadExpanded, setKeypadExpanded] = useState(true);

  const voice = useVoiceBingo({
    mode: voiceMode,
    calledSet,
    onAutoCall: onCallNumber,
  });

  const suggestionMatches = useMemo(() => {
    if (!voice.pendingSuggestion) return [];
    return findCardsContainingNumber(cards, voice.pendingSuggestion.number);
  }, [cards, voice.pendingSuggestion]);

  const parsedNum = digits.length > 0 ? parseInt(digits, 10) : null;
  const isValidNum = parsedNum !== null && parsedNum >= 1 && parsedNum <= 75;
  const previewLetter = isValidNum && parsedNum !== null ? getLetterForNumber(parsedNum) : null;
  const isOutOfRange = digits.length > 0 && !isValidNum;

  const appendDigit = useCallback((d: string) => {
    setInputError(null);
    setDigits((prev) => {
      if (prev.length >= 2) {
        return d === '0' ? '' : d;
      }
      if (prev === '' && d === '0') {
        return '';
      }
      return prev + d;
    });
  }, []);

  const handleBackspace = useCallback(() => {
    setInputError(null);
    setDigits((prev) => prev.slice(0, -1));
  }, []);

  const handleClear = useCallback(() => {
    setInputError(null);
    setDigits('');
  }, []);

  const handleSubmit = useCallback(() => {
    if (!isValidNum || parsedNum === null) {
      setInputError('Digite um número entre 1 e 75.');
      return;
    }
    setInputError(null);
    onCallNumber(parsedNum);
    setDigits('');
  }, [isValidNum, parsedNum, onCallNumber]);

  // Allow direct physical keyboard typing on desktop when no modal/input is focused
  useEffect(() => {
    if (!keyboardActive) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendDigit(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClear();
      } else if (e.key === 'Enter' && digits.length > 0) {
        e.preventDefault();
        handleSubmit();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [keyboardActive, digits.length, appendDigit, handleBackspace, handleClear, handleSubmit]);

  const recentCalled = [...calledNumbers].reverse().slice(0, 10);

  return (
    <aside
      className={`caller-dock ${keypadExpanded ? 'is-expanded' : 'is-collapsed'}`}
      aria-label="Teclado numérico de números sorteados"
    >
      {/* Voice suggestion banner (Mode 1: 1-tap Confirm) */}
      {voice.pendingSuggestion && (
        <div id="voice-suggestion-banner" className="voice-suggestion-bar" role="status" aria-live="polite">
          <div className="voice-suggestion-info">
            <span className="voice-ball">
              {formatBingoNumber(voice.pendingSuggestion.number)}
            </span>
            <span className="voice-suggestion-text">
              {suggestionMatches.length > 0 ? (
                <>
                  <strong>Você tem!</strong> ({suggestionMatches.map((h) => h.card.name).join(', ')})
                </>
              ) : (
                'Ouvi no salão — confirmar?'
              )}
            </span>
          </div>
          <div className="voice-suggestion-actions">
            <button
              id="btn-voice-confirm"
              type="button"
              className="btn btn-emerald btn-sm"
              onClick={voice.confirmSuggestion}
            >
              <Check size={14} />
              <span>Marcar</span>
            </button>
            <button
              id="btn-voice-dismiss"
              type="button"
              className="btn btn-ghost btn-icon voice-dismiss-btn"
              onClick={voice.dismissSuggestion}
              aria-label="Ignorar sugestão"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}

      {/* Active mic status + Confirmar/Auto switch (only shown when mic is ON) */}
      {voice.isListening && (
        <div className="voice-status-bar" role="status" aria-live="polite">
          <div className="voice-status-left">
            <span className="voice-live-dot" aria-hidden="true" />
            <span className="voice-status-text">
              {voice.lastTranscript ? `“${voice.lastTranscript}”` : 'Ouvindo números...'}
            </span>
          </div>

          <div className="voice-mode-switch" role="group" aria-label="Modo de voz">
            <button
              id="btn-voice-mode-confirm"
              type="button"
              className={`voice-mode-opt ${voiceMode === 'confirm' ? 'active' : ''}`}
              onClick={() => onChangeVoiceMode('confirm')}
              aria-pressed={voiceMode === 'confirm'}
            >
              Confirmar
            </button>
            <button
              id="btn-voice-mode-auto"
              type="button"
              className={`voice-mode-opt ${voiceMode === 'auto' ? 'active' : ''}`}
              onClick={() => onChangeVoiceMode('auto')}
              aria-pressed={voiceMode === 'auto'}
            >
              Auto
            </button>
          </div>
        </div>
      )}

      {voice.voiceError && (
        <div className="keypad-inline-error" role="alert">
          {voice.voiceError}
        </div>
      )}

      {/* Feedback strip (compact on mobile, full on desktop) */}
      {lastFeedback && !voice.pendingSuggestion && (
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
            <span className="feedback-text">
              {lastFeedback.action === 'removed' ? (
                'Desmarcado.'
              ) : lastFeedback.matchedCards.length > 0 ? (
                <>
                  <CheckCircle2
                    size={14}
                    style={{ display: 'inline', verticalAlign: '-2px', marginRight: 4 }}
                  />
                  {lastFeedback.alreadyCalled ? 'Já marcado' : 'Tem!'} em{' '}
                  <strong>{lastFeedback.matchedCards.map((c) => c.name).join(', ')}</strong>
                </>
              ) : lastFeedback.alreadyCalled ? (
                'Já cantado — não tem.'
              ) : (
                'Nenhuma cartela possui.'
              )}
            </span>
          </div>

          {lastFeedback.action === 'added' && (
            <button
              id="btn-undo-last-call"
              type="button"
              className="btn btn-ghost btn-sm feedback-undo-btn"
              onClick={() => onRemoveNumber(lastFeedback.number)}
            >
              <Undo2 size={14} />
              <span>Desfazer</span>
            </button>
          )}
        </div>
      )}

      {/* Visor + Submit Row */}
      <div className="keypad-visor-row">
        <div
          id="keypad-display"
          className={`keypad-visor ${isOutOfRange ? 'is-invalid' : ''} ${
            isValidNum ? 'is-ready' : ''
          }`}
          role="status"
          aria-live="polite"
          aria-label="Número digitado"
        >
          {digits ? (
            <span className="keypad-visor-digits">{digits}</span>
          ) : (
            <span className="keypad-visor-placeholder">Nº (1–75)</span>
          )}

          {previewLetter && parsedNum !== null && (
            <span className="keypad-visor-pill">{formatBingoNumber(parsedNum)}</span>
          )}
          {isOutOfRange && <span className="keypad-visor-pill invalid">1–75</span>}
        </div>

        <button
          id="btn-keypad-backspace"
          type="button"
          className="btn btn-secondary keypad-action-btn"
          onClick={handleBackspace}
          disabled={digits.length === 0}
          aria-label="Apagar último dígito"
          title="Apagar"
        >
          <Delete size={19} />
        </button>

        <button
          id="btn-submit-number"
          type="button"
          className={`btn keypad-submit-btn ${isValidNum ? 'btn-emerald' : 'btn-dark'}`}
          onClick={handleSubmit}
          disabled={!isValidNum}
        >
          <Check size={18} />
          <span>Marcar</span>
        </button>

        <button
          id="btn-toggle-keypad"
          type="button"
          className="btn btn-ghost btn-icon keypad-collapse-btn"
          onClick={() => setKeypadExpanded((prev) => !prev)}
          aria-label={keypadExpanded ? 'Recolher teclado' : 'Abrir teclado'}
          title={keypadExpanded ? 'Recolher teclado' : 'Abrir teclado'}
        >
          {keypadExpanded ? <ChevronDown size={19} /> : <ChevronUp size={19} />}
        </button>
      </div>

      {inputError && (
        <div className="keypad-inline-error" role="alert">
          {inputError}
        </div>
      )}

      {/* Built-in Keypad: Compact 2x5 on portrait phones, square 3x4 on Z Fold & desktop */}
      {keypadExpanded && (
        <>
          <div className="keypad-grid-mobile" role="group" aria-label="Teclado numérico compacto">
            <div className="keypad-mobile-row">
              {MOBILE_ROW_1.map((digit) => (
                <button
                  key={digit}
                  id={`keypad-m-${digit}`}
                  type="button"
                  className="keypad-key"
                  onClick={() => appendDigit(digit)}
                >
                  {digit}
                </button>
              ))}
            </div>
            <div className="keypad-mobile-row">
              {MOBILE_ROW_2.map((digit) => (
                <button
                  key={digit}
                  id={`keypad-m-${digit}`}
                  type="button"
                  className="keypad-key"
                  onClick={() => appendDigit(digit)}
                >
                  {digit}
                </button>
              ))}
            </div>
          </div>

          <div className="keypad-grid-desktop" role="group" aria-label="Teclado numérico">
            {DESKTOP_KEYS.map((digit) => (
              <button
                key={digit}
                id={`keypad-d-${digit}`}
                type="button"
                className="keypad-key"
                onClick={() => appendDigit(digit)}
              >
                {digit}
              </button>
            ))}
            <button
              id="keypad-d-clear"
              type="button"
              className="keypad-key keypad-key-util"
              onClick={handleClear}
              disabled={digits.length === 0}
            >
              Limpar
            </button>
            <button
              id="keypad-d-0"
              type="button"
              className="keypad-key"
              onClick={() => appendDigit('0')}
            >
              0
            </button>
            <button
              id="keypad-d-back"
              type="button"
              className="keypad-key keypad-key-util"
              onClick={handleBackspace}
              disabled={digits.length === 0}
              aria-label="Apagar"
            >
              <Delete size={18} />
            </button>
          </div>
        </>
      )}

      {/* Quick utility row: Voice Listen + Board 1-75 + New Round + Side Swap */}
      <div className="keypad-tools-row">
        <button
          id="btn-voice-toggle"
          type="button"
          className={`btn btn-sm ${voice.isListening ? 'btn-primary voice-btn-active' : 'btn-secondary'}`}
          onClick={voice.toggleListening}
          disabled={!voice.isSupported}
          title={
            !voice.isSupported
              ? 'Seu navegador não suporta reconhecimento de voz (use Chrome no Android)'
              : voice.isListening
                ? 'Parar de ouvir o salão'
                : 'Ouvir números cantados no microfone'
          }
          aria-pressed={voice.isListening}
        >
          {voice.isListening ? <MicOff size={15} /> : <Mic size={15} />}
          <span>{voice.isListening ? 'Parar' : 'Ouvir'}</span>
        </button>

        <button
          id="btn-open-board"
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={onOpenBoard}
        >
          <Grid3x3 size={15} />
          <span>Tabela ({calledNumbers.length})</span>
        </button>

        {calledNumbers.length > 0 && (
          <button
            id="btn-reset-round"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onResetRound}
            title="Limpa apenas os números cantados e mantém suas cartelas"
          >
            <RotateCcw size={14} />
            <span>Nova</span>
          </button>
        )}

        <button
          id="btn-swap-keypad-side"
          type="button"
          className="btn btn-secondary btn-sm keypad-swap-btn"
          onClick={onToggleKeypadSide}
          title={
            keypadSide === 'right'
              ? 'Mover teclado para a esquerda'
              : 'Mover teclado para a direita'
          }
          aria-label={
            keypadSide === 'right'
              ? 'Mover teclado para a esquerda'
              : 'Mover teclado para a direita'
          }
        >
          <ArrowLeftRight size={14} />
        </button>

        {!keypadExpanded && (
          <button
            type="button"
            className="btn btn-dark btn-sm keypad-reopen-btn"
            onClick={() => setKeypadExpanded(true)}
          >
            <Keyboard size={14} />
            <span>Teclado</span>
          </button>
        )}
      </div>

      {/* Recent Called Pills */}
      {recentCalled.length > 0 && (
        <div className="recent-row">
          <span className="recent-label">Últimos:</span>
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
                  <X size={11} />
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      <p className="keypad-desktop-tip">
        <Keyboard size={13} /> Dica: digite no teclado ou clique em Ouvir para reconhecer a voz.
      </p>
    </aside>
  );
}
