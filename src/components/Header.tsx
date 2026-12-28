import { Camera, Plus, Volume2, VolumeX } from 'lucide-react';

interface HeaderProps {
  cardCount: number;
  calledCount: number;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenScanner: () => void;
  onOpenManualCreate: () => void;
}

export function Header({
  cardCount,
  calledCount,
  soundEnabled,
  onToggleSound,
  onOpenScanner,
  onOpenManualCreate,
}: HeaderProps) {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            B
          </div>
          <div>
            <h1 className="brand-title">Bingo Helper</h1>
            <p className="brand-subtitle">
              {cardCount === 0
                ? 'Scanner OCR local e conferidor de cartelas 5×5'
                : `${cardCount} ${cardCount === 1 ? 'cartela ativa' : 'cartelas ativas'} • ${calledCount}/75 números cantados`}
            </p>
          </div>
        </div>

        <nav className="header-actions" aria-label="Ações principais">
          <button
            id="btn-toggle-sound"
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onToggleSound}
            title={soundEnabled ? 'Desativar sons' : 'Ativar sons'}
            aria-label={soundEnabled ? 'Desativar sons' : 'Ativar sons'}
            aria-pressed={soundEnabled}
          >
            {soundEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
          </button>

          <button
            id="btn-header-manual"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenManualCreate}
          >
            <Plus size={16} />
            <span>Manual</span>
          </button>

          <button
            id="btn-header-scan"
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onOpenScanner}
          >
            <Camera size={16} />
            <span>Escanear Cartela</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
