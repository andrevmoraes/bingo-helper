import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Plus, Sparkles } from 'lucide-react';
import type { BingoCard, CallFeedback, CardColor, WinMode } from './types/bingo';
import {
  CARD_COLORS,
  WIN_MODES,
  evaluateCard,
  findCardsContainingNumber,
  generateRandomCard,
  getLetterForNumber,
} from './utils/bingoLogic';
import { playBingoSound, playMatchSound, playMissSound } from './utils/sound';
import { loadPersistedState, savePersistedState } from './utils/storage';
import { Header } from './components/Header';
import { NumberCallerBar } from './components/NumberCallerBar';
import { BingoCardView } from './components/BingoCardView';
import { BoardModal } from './components/BoardModal';
import { ScannerModal } from './components/ScannerModal';
import { CardEditorModal } from './components/CardEditorModal';
import { WinBanner } from './components/WinBanner';

export function App() {
  const initial = useMemo(() => loadPersistedState(), []);

  const [cards, setCards] = useState<BingoCard[]>(initial.cards);
  const [calledNumbers, setCalledNumbers] = useState<number[]>(initial.calledNumbers);
  const [winMode, setWinMode] = useState<WinMode>(initial.winMode);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(initial.soundEnabled);
  const [lastFeedback, setLastFeedback] = useState<CallFeedback | null>(null);

  // Modals
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isBoardOpen, setIsBoardOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<BingoCard | 'new' | null>(null);

  // Persist to localStorage automatically
  useEffect(() => {
    savePersistedState({ cards, calledNumbers, winMode, soundEnabled });
  }, [cards, calledNumbers, winMode, soundEnabled]);

  const calledSet = useMemo(() => new Set(calledNumbers), [calledNumbers]);
  const latestNumber = calledNumbers.length > 0 ? calledNumbers[calledNumbers.length - 1] : null;

  const evaluatedCards = useMemo(() => {
    return cards.map((card) => ({
      card,
      evaluation: evaluateCard(card, calledSet, winMode),
    }));
  }, [cards, calledSet, winMode]);

  const winners = useMemo(
    () => evaluatedCards.filter((item) => item.evaluation.isWinner),
    [evaluatedCards]
  );

  // Play BINGO celebration chime only when a new winner appears
  const prevWinnerIdsRef = useRef<Set<string>>(new Set(winners.map((w) => w.card.id)));
  useEffect(() => {
    const prev = prevWinnerIdsRef.current;
    const hasNewWinner = winners.some((w) => !prev.has(w.card.id));
    if (hasNewWinner && soundEnabled) {
      playBingoSound();
    }
    prevWinnerIdsRef.current = new Set(winners.map((w) => w.card.id));
  }, [winners, soundEnabled]);

  const nextColor: CardColor = CARD_COLORS[cards.length % CARD_COLORS.length].id;

  const handleCallNumber = (num: number) => {
    const letter = getLetterForNumber(num);
    if (!letter) return;

    const alreadyCalled = calledSet.has(num);
    const hits = findCardsContainingNumber(cards, num);
    const matchedCards = hits.map((h) => ({
      id: h.card.id,
      name: h.card.name,
      color: h.card.color,
    }));

    if (!alreadyCalled) {
      setCalledNumbers((prev) => [...prev, num]);
      if (soundEnabled) {
        if (matchedCards.length > 0) playMatchSound();
        else playMissSound();
      }
    }

    setLastFeedback({
      number: num,
      letter,
      matchedCards,
      alreadyCalled,
      action: 'added',
      timestamp: Date.now(),
    });
  };

  const handleRemoveNumber = (num: number) => {
    const letter = getLetterForNumber(num);
    if (!letter) return;

    setCalledNumbers((prev) => prev.filter((n) => n !== num));
    setLastFeedback({
      number: num,
      letter,
      matchedCards: [],
      alreadyCalled: false,
      action: 'removed',
      timestamp: Date.now(),
    });
  };

  const handleToggleNumber = (num: number) => {
    if (calledSet.has(num)) {
      handleRemoveNumber(num);
    } else {
      handleCallNumber(num);
    }
  };

  const handleResetRound = () => {
    if (calledNumbers.length === 0) return;
    setCalledNumbers([]);
    setLastFeedback(null);
  };

  const handleSaveCard = (savedCard: BingoCard) => {
    setCards((prev) => {
      const exists = prev.some((c) => c.id === savedCard.id);
      return exists ? prev.map((c) => (c.id === savedCard.id ? savedCard : c)) : [...prev, savedCard];
    });
    setIsScannerOpen(false);
    setEditingCard(null);
  };

  const handleDeleteCard = (card: BingoCard) => {
    const confirmed = window.confirm(`Remover "${card.name}" das suas cartelas?`);
    if (!confirmed) return;
    setCards((prev) => prev.filter((c) => c.id !== card.id));
  };

  const handleLoadDemoCards = () => {
    const demo1 = generateRandomCard('Cartela Vermelha', 'vermilion');
    const demo2 = generateRandomCard('Cartela Azul', 'cobalt');
    setCards([demo1, demo2]);
    setCalledNumbers([]);
    setLastFeedback(null);
  };

  const almostWinCount = evaluatedCards.filter(
    (item) => !item.evaluation.isWinner && item.evaluation.missingForWin.length > 0
  ).length;

  return (
    <div className="app-shell">
      <Header
        cardCount={cards.length}
        calledCount={calledNumbers.length}
        soundEnabled={soundEnabled}
        onToggleSound={() => setSoundEnabled((prev) => !prev)}
        onOpenScanner={() => setIsScannerOpen(true)}
        onOpenManualCreate={() => setEditingCard('new')}
      />

      <main className="app-main">
        {cards.length === 0 ? (
          <section className="empty-stage" aria-label="Boas-vindas">
            <span className="empty-stage-badge">
              <Sparkles size={13} />
              <span>OCR 100% Local • Sem API</span>
            </span>
            <h2>Fotografe sua cartela e confira cada número em segundos</h2>
            <p>
              Tire uma foto da cartela de bingo 5×5, o sistema lê os números direto no seu
              navegador e marca todas as suas cartelas automaticamente conforme os números forem
              cantados.
            </p>

            <div className="empty-actions">
              <button
                id="btn-empty-scan"
                type="button"
                className="btn btn-primary btn-lg"
                onClick={() => setIsScannerOpen(true)}
              >
                <Camera size={20} />
                <span>Escanear Cartela pela Foto</span>
              </button>

              <button
                id="btn-empty-manual"
                type="button"
                className="btn btn-secondary btn-lg"
                onClick={() => setEditingCard('new')}
              >
                <Plus size={20} />
                <span>Digitar Cartela Manual</span>
              </button>
            </div>

            <div className="how-it-works-grid">
              <div className="how-step">
                <span className="how-step-num">1</span>
                <h3>Tire foto ou envie</h3>
                <p>Use a câmera do celular ou escolha da galeria e ajuste a grade 5×5 nos números.</p>
              </div>
              <div className="how-step">
                <span className="how-step-num">2</span>
                <h3>Confira num toque</h3>
                <p>O OCR local lê cada célula e destaca se algum dígito precisar de correção.</p>
              </div>
              <div className="how-step">
                <span className="how-step-num">3</span>
                <h3>Digite e jogue</h3>
                <p>Informe o número falado e o app valida todas as cartelas, avisando "Por 1!" e BINGO.</p>
              </div>
            </div>

            <p className="demo-shortcut">
              Quer experimentar o conferidor agora?{' '}
              <button id="btn-load-demo" type="button" onClick={handleLoadDemoCards}>
                Gerar 2 cartelas de demonstração
              </button>
            </p>
          </section>
        ) : (
          <>
            <WinBanner winners={winners} onResetRound={handleResetRound} />

            <NumberCallerBar
              calledNumbers={calledNumbers}
              lastFeedback={lastFeedback}
              onCallNumber={handleCallNumber}
              onRemoveNumber={handleRemoveNumber}
              onOpenBoard={() => setIsBoardOpen(true)}
              onResetRound={handleResetRound}
            />

            <div className="cards-toolbar">
              <div className="cards-heading-group">
                <h2 className="cards-heading">Minhas Cartelas</h2>
                <span className="cards-meta">
                  {cards.length} {cards.length === 1 ? 'cartela' : 'cartelas'}
                  {almostWinCount > 0 && ` • ${almostWinCount} por 1 número!`}
                </span>
              </div>

              <div className="win-mode-group">
                <span className="win-mode-label">Regra da rodada:</span>
                <div className="win-mode-pills" role="radiogroup" aria-label="Modo de vitória">
                  {WIN_MODES.map((mode) => (
                    <button
                      key={mode.id}
                      id={`btn-mode-${mode.id}`}
                      type="button"
                      role="radio"
                      aria-checked={winMode === mode.id}
                      className={`win-mode-pill ${winMode === mode.id ? 'active' : ''}`}
                      onClick={() => setWinMode(mode.id)}
                      title={mode.description}
                    >
                      {mode.shortLabel}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <section className="cards-grid" aria-label="Lista de cartelas de bingo">
              {evaluatedCards.map(({ card, evaluation }) => (
                <BingoCardView
                  key={card.id}
                  card={card}
                  evaluation={evaluation}
                  calledSet={calledSet}
                  latestNumber={latestNumber}
                  onToggleNumber={handleToggleNumber}
                  onEdit={(c) => setEditingCard(c)}
                  onDelete={handleDeleteCard}
                />
              ))}
            </section>
          </>
        )}
      </main>

      {isScannerOpen && (
        <ScannerModal
          nextCardNumber={cards.length + 1}
          defaultColor={nextColor}
          onSaveCard={handleSaveCard}
          onClose={() => setIsScannerOpen(false)}
        />
      )}

      {editingCard !== null && (
        <CardEditorModal
          existingCard={editingCard === 'new' ? null : editingCard}
          nextCardNumber={cards.length + 1}
          defaultColor={nextColor}
          onSave={handleSaveCard}
          onClose={() => setEditingCard(null)}
        />
      )}

      {isBoardOpen && (
        <BoardModal
          cards={cards}
          calledSet={calledSet}
          onToggleNumber={handleToggleNumber}
          onClose={() => setIsBoardOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
