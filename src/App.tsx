import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Flame, Layers, Plus, Sparkles, Trophy } from 'lucide-react';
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
import {
  STORAGE_KEY,
  loadPersistedState,
  parsePersistedPayload,
  savePersistedState,
  type KeypadSide,
  type PersistedState,
  type ThemeMode,
} from './utils/storage';
import { Header } from './components/Header';
import { NumberCallerBar } from './components/NumberCallerBar';
import { BingoCardView } from './components/BingoCardView';
import { BoardModal } from './components/BoardModal';
import { ScannerModal } from './components/ScannerModal';
import { CardEditorModal } from './components/CardEditorModal';
import { WinBanner } from './components/WinBanner';
import { BackupModal } from './components/BackupModal';

export function App() {
  const initial = useMemo(() => loadPersistedState(), []);

  const [cards, setCards] = useState<BingoCard[]>(initial.cards);
  const [calledNumbers, setCalledNumbers] = useState<number[]>(initial.calledNumbers);
  const [winMode, setWinMode] = useState<WinMode>(initial.winMode);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(initial.soundEnabled);
  const [keypadSide, setKeypadSide] = useState<KeypadSide>(initial.keypadSide);
  const [themeMode, setThemeMode] = useState<ThemeMode>(initial.themeMode);
  const [lastFeedback, setLastFeedback] = useState<CallFeedback | null>(null);

  // Mobile / foldable single-card focus ('all' shows every card stacked, or specific card ID)
  const [focusedCardId, setFocusedCardId] = useState<string>('first');

  // Modals
  const [isScannerOpen, setIsScannerOpen] = useState(false);
  const [isBoardOpen, setIsBoardOpen] = useState(false);
  const [isBackupOpen, setIsBackupOpen] = useState(false);
  const [editingCard, setEditingCard] = useState<BingoCard | 'new' | null>(null);

  // Live system theme sync (matches Android/iOS dark mode automatically when themeMode === 'system')
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const applyTheme = () => {
      const resolved =
        themeMode === 'dark' || (themeMode === 'system' && media.matches) ? 'dark' : 'light';
      document.documentElement.setAttribute('data-resolved-theme', resolved);
    };

    applyTheme();
    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [themeMode]);

  // Keep latest state ref for synchronous flush on pagehide/beforeunload
  const stateRef = useRef({ cards, calledNumbers, winMode, soundEnabled, keypadSide, themeMode });
  useEffect(() => {
    stateRef.current = { cards, calledNumbers, winMode, soundEnabled, keypadSide, themeMode };
    savePersistedState({ cards, calledNumbers, winMode, soundEnabled, keypadSide, themeMode });
  }, [cards, calledNumbers, winMode, soundEnabled, keypadSide, themeMode]);

  // Extra persistence safeguard on page hide & cross-tab storage sync
  useEffect(() => {
    const flushNow = () => {
      savePersistedState(stateRef.current);
    };

    const handleStorageSync = (e: StorageEvent) => {
      if (e.key !== STORAGE_KEY || !e.newValue) return;
      const synced = parsePersistedPayload(e.newValue);
      if (!synced) return;
      setCards(synced.cards);
      setCalledNumbers(synced.calledNumbers);
      setWinMode(synced.winMode);
      setSoundEnabled(synced.soundEnabled);
      setKeypadSide(synced.keypadSide);
      setThemeMode(synced.themeMode);
    };

    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('storage', handleStorageSync);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('beforeunload', flushNow);
      window.removeEventListener('storage', handleStorageSync);
    };
  }, []);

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

  // Resolve effective focused card ID for mobile single-screen tab view
  const effectiveFocusedId = useMemo(() => {
    if (cards.length <= 1) return cards[0]?.id ?? 'all';
    if (focusedCardId === 'all') return 'all';
    if (cards.some((c) => c.id === focusedCardId)) return focusedCardId;
    return cards[0].id;
  }, [cards, focusedCardId]);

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
  const anyModalOpen = isScannerOpen || isBoardOpen || isBackupOpen || editingCard !== null;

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
      const nextCalled = [...calledNumbers, num];
      setCalledNumbers(nextCalled);
      savePersistedState({
        cards,
        calledNumbers: nextCalled,
        winMode,
        soundEnabled,
        keypadSide,
        themeMode,
      });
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

    const nextCalled = calledNumbers.filter((n) => n !== num);
    setCalledNumbers(nextCalled);
    savePersistedState({
      cards,
      calledNumbers: nextCalled,
      winMode,
      soundEnabled,
      keypadSide,
      themeMode,
    });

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
    savePersistedState({
      cards,
      calledNumbers: [],
      winMode,
      soundEnabled,
      keypadSide,
      themeMode,
    });
  };

  const handleSaveCard = (savedCard: BingoCard) => {
    const exists = cards.some((c) => c.id === savedCard.id);
    const nextCards = exists
      ? cards.map((c) => (c.id === savedCard.id ? savedCard : c))
      : [...cards, savedCard];

    setCards(nextCards);
    setFocusedCardId(savedCard.id);
    savePersistedState({
      cards: nextCards,
      calledNumbers,
      winMode,
      soundEnabled,
      keypadSide,
      themeMode,
    });
    setIsScannerOpen(false);
    setEditingCard(null);
  };

  const handleDeleteCard = (card: BingoCard) => {
    const confirmed = window.confirm(`Remover "${card.name}" das suas cartelas?`);
    if (!confirmed) return;
    const nextCards = cards.filter((c) => c.id !== card.id);
    setCards(nextCards);
    savePersistedState({
      cards: nextCards,
      calledNumbers,
      winMode,
      soundEnabled,
      keypadSide,
      themeMode,
    });
  };

  const handleLoadDemoCards = () => {
    const demo1 = generateRandomCard('Cartela Vermelha', 'vermilion');
    const demo2 = generateRandomCard('Cartela Azul', 'cobalt');
    const nextCards = [demo1, demo2];
    setCards(nextCards);
    setFocusedCardId(demo1.id);
    setCalledNumbers([]);
    setLastFeedback(null);
    savePersistedState({
      cards: nextCards,
      calledNumbers: [],
      winMode,
      soundEnabled,
      keypadSide,
      themeMode,
    });
  };

  const handleRestoreState = (restored: PersistedState) => {
    setCards(restored.cards);
    setCalledNumbers(restored.calledNumbers);
    setWinMode(restored.winMode);
    setSoundEnabled(restored.soundEnabled);
    setKeypadSide(restored.keypadSide);
    setThemeMode(restored.themeMode);
    setLastFeedback(null);
    savePersistedState({
      cards: restored.cards,
      calledNumbers: restored.calledNumbers,
      winMode: restored.winMode,
      soundEnabled: restored.soundEnabled,
      keypadSide: restored.keypadSide,
      themeMode: restored.themeMode,
    });
  };

  const handleCycleTheme = () => {
    setThemeMode((prev) => (prev === 'system' ? 'dark' : prev === 'dark' ? 'light' : 'system'));
  };

  const almostWinCount = evaluatedCards.filter(
    (item) => !item.evaluation.isWinner && item.evaluation.missingForWin.length > 0
  ).length;

  return (
    <div className={`app-shell ${cards.length > 0 ? 'has-active-game' : ''}`}>
      <Header
        cardCount={cards.length}
        calledCount={calledNumbers.length}
        soundEnabled={soundEnabled}
        themeMode={themeMode}
        onToggleSound={() => setSoundEnabled((prev) => !prev)}
        onCycleTheme={handleCycleTheme}
        onOpenBackup={() => setIsBackupOpen(true)}
        onOpenScanner={() => setIsScannerOpen(true)}
        onOpenManualCreate={() => setEditingCard('new')}
      />

      <main className="app-main">
        {cards.length === 0 ? (
          <section className="empty-stage" aria-label="Boas-vindas">
            <span className="empty-stage-badge">
              <Sparkles size={13} />
              <span>OCR 100% Local • Salvo no Aparelho</span>
            </span>
            <h2>Fotografe sua cartela e confira cada número em segundos</h2>
            <p>
              Tire uma foto da cartela de bingo 5×5, o sistema lê os números direto no navegador e
              você marca tudo pelo teclado embutido sem sair da tela.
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
                <p>Use a câmera ou galeria e ajuste os 4 cantos sobre a grade 5×5.</p>
              </div>
              <div className="how-step">
                <span className="how-step-num">2</span>
                <h3>Confira num toque</h3>
                <p>O OCR local lê cada célula e salva automaticamente no seu aparelho.</p>
              </div>
              <div className="how-step">
                <span className="how-step-num">3</span>
                <h3>Marque sem sair da tela</h3>
                <p>Use o teclado numérico embutido para marcar e ver alertas de "Por 1!" e BINGO.</p>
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
          <div className={`game-cockpit keypad-side-${keypadSide}`}>
            {/* Cards workspace column */}
            <div className="game-cards-column">
              <WinBanner winners={winners} onResetRound={handleResetRound} />

              <div className="cards-toolbar">
                <div className="cards-heading-group">
                  <h2 className="cards-heading">Minhas Cartelas</h2>
                  <span className="cards-meta">
                    {cards.length} {cards.length === 1 ? 'cartela' : 'cartelas'}
                    {almostWinCount > 0 && ` • ${almostWinCount} por 1!`}
                  </span>
                </div>

                <div className="win-mode-group">
                  <label className="win-mode-mobile-select-wrap" aria-label="Regra da rodada">
                    <span>Regra:</span>
                    <select
                      id="select-mode-mobile"
                      className="win-mode-mobile-select"
                      value={winMode}
                      onChange={(e) => setWinMode(e.target.value as WinMode)}
                    >
                      {WIN_MODES.map((mode) => (
                        <option key={mode.id} value={mode.id}>
                          {mode.shortLabel}
                        </option>
                      ))}
                    </select>
                  </label>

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

              {/* Quick card switcher tabs for portrait phones & Z Fold square screen */}
              {cards.length > 1 && (
                <div className="mobile-card-tabs" role="tablist" aria-label="Alternar cartela visível">
                  {evaluatedCards.map(({ card, evaluation }) => {
                    const colorHex =
                      CARD_COLORS.find((c) => c.id === card.color)?.hex ?? CARD_COLORS[0].hex;
                    const isSelected = effectiveFocusedId === card.id;
                    return (
                      <button
                        key={card.id}
                        type="button"
                        role="tab"
                        aria-selected={isSelected}
                        className={`mobile-card-tab ${isSelected ? 'active' : ''} ${
                          evaluation.isWinner
                            ? 'tab-winner'
                            : evaluation.missingForWin.length > 0
                              ? 'tab-almost'
                              : ''
                        }`}
                        onClick={() => setFocusedCardId(card.id)}
                      >
                        <span
                          className="card-color-dot"
                          style={{ backgroundColor: colorHex }}
                          aria-hidden="true"
                        />
                        <span className="mobile-card-tab-name">{card.name}</span>
                        {evaluation.isWinner ? (
                          <Trophy size={13} />
                        ) : evaluation.missingForWin.length > 0 ? (
                          <Flame size={13} />
                        ) : (
                          <span className="mobile-card-tab-count">
                            {evaluation.markedCount}/{evaluation.totalNumbers}
                          </span>
                        )}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    role="tab"
                    aria-selected={effectiveFocusedId === 'all'}
                    className={`mobile-card-tab ${effectiveFocusedId === 'all' ? 'active' : ''}`}
                    onClick={() => setFocusedCardId('all')}
                  >
                    <Layers size={13} />
                    <span>Todas</span>
                  </button>
                </div>
              )}

              <section className="cards-grid" aria-label="Lista de cartelas de bingo">
                {evaluatedCards.map(({ card, evaluation }) => {
                  const hiddenOnMobile =
                    cards.length > 1 &&
                    effectiveFocusedId !== 'all' &&
                    effectiveFocusedId !== card.id;

                  return (
                    <div
                      key={card.id}
                      className={hiddenOnMobile ? 'card-slot-hidden-mobile' : 'card-slot'}
                    >
                      <BingoCardView
                        card={card}
                        evaluation={evaluation}
                        calledSet={calledSet}
                        latestNumber={latestNumber}
                        onToggleNumber={handleToggleNumber}
                        onEdit={(c) => setEditingCard(c)}
                        onDelete={handleDeleteCard}
                      />
                    </div>
                  );
                })}
              </section>
            </div>

            {/* Built-in Numeric Keypad Column (side-by-side on Z Fold & desktop, docked bottom on portrait phone) */}
            <NumberCallerBar
              calledNumbers={calledNumbers}
              lastFeedback={lastFeedback}
              keyboardActive={!anyModalOpen}
              keypadSide={keypadSide}
              onToggleKeypadSide={() =>
                setKeypadSide((prev) => (prev === 'right' ? 'left' : 'right'))
              }
              onCallNumber={handleCallNumber}
              onRemoveNumber={handleRemoveNumber}
              onOpenBoard={() => setIsBoardOpen(true)}
              onResetRound={handleResetRound}
            />
          </div>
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

      {isBackupOpen && (
        <BackupModal
          cards={cards}
          calledNumbers={calledNumbers}
          winMode={winMode}
          soundEnabled={soundEnabled}
          onRestoreState={handleRestoreState}
          onClose={() => setIsBackupOpen(false)}
        />
      )}
    </div>
  );
}

export default App;
