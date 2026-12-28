import { RotateCcw, Trophy } from 'lucide-react';
import type { BingoCard, CardEvaluation } from '../types/bingo';

interface WinBannerProps {
  winners: Array<{ card: BingoCard; evaluation: CardEvaluation }>;
  onResetRound: () => void;
}

export function WinBanner({ winners, onResetRound }: WinBannerProps) {
  if (winners.length === 0) return null;

  return (
    <section className="win-banner" role="alert" aria-live="assertive">
      <div className="win-banner-content">
        <div className="win-banner-icon" aria-hidden="true">
          <Trophy size={24} />
        </div>
        <div>
          <h2>BINGO! Você bateu!</h2>
          <p>
            {winners
              .map(({ card, evaluation }) => `${card.name} (${evaluation.winningPatternNames.join(', ')})`)
              .join(' • ')}
          </p>
        </div>
      </div>

      <div className="win-banner-actions">
        <button
          id="btn-win-new-round"
          type="button"
          className="btn btn-win-light btn-sm"
          onClick={onResetRound}
        >
          <RotateCcw size={15} />
          <span>Iniciar Nova Rodada</span>
        </button>
      </div>
    </section>
  );
}
