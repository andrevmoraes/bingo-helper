import { Camera, HardDrive, Monitor, Moon, Plus, Sun, Volume2, VolumeX } from 'lucide-react';
import type { ThemeMode } from '../utils/storage';

interface HeaderProps {
  cardCount: number;
  calledCount: number;
  soundEnabled: boolean;
  themeMode: ThemeMode;
  onToggleSound: () => void;
  onCycleTheme: () => void;
  onOpenBackup: () => void;
  onOpenScanner: () => void;
  onOpenManualCreate: () => void;
}

const THEME_LABELS: Record<ThemeMode, string> = {
  system: 'Tema: Automático (segue o celular)',
  dark: 'Tema: Escuro OLED (Windows Phone)',
  light: 'Tema: Claro',
};

export function Header({
  cardCount,
  calledCount,
  soundEnabled,
  themeMode,
  onToggleSound,
  onCycleTheme,
  onOpenBackup,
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
                ? 'Scanner OCR local e conferidor 5×5'
                : `${cardCount} ${cardCount === 1 ? 'cartela' : 'cartelas'} • ${calledCount}/75 cantados • salvo localmente`}
            </p>
          </div>
        </div>

        <nav className="header-actions" aria-label="Ações principais">
          <button
            id="btn-cycle-theme"
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onCycleTheme}
            title={THEME_LABELS[themeMode]}
            aria-label={THEME_LABELS[themeMode]}
          >
            {themeMode === 'system' ? (
              <Monitor size={17} />
            ) : themeMode === 'dark' ? (
              <Moon size={17} />
            ) : (
              <Sun size={17} />
            )}
          </button>

          <button
            id="btn-open-backup"
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onOpenBackup}
            title="Dados salvos localmente e backup"
            aria-label="Dados salvos localmente e backup"
          >
            <HardDrive size={17} />
          </button>

          <button
            id="btn-toggle-sound"
            type="button"
            className="btn btn-secondary btn-icon"
            onClick={onToggleSound}
            title={soundEnabled ? 'Desativar sons' : 'Ativar sons'}
            aria-label={soundEnabled ? 'Desativar sons' : 'Ativar sons'}
            aria-pressed={soundEnabled}
          >
            {soundEnabled ? <Volume2 size={17} /> : <VolumeX size={17} />}
          </button>

          <button
            id="btn-header-manual"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenManualCreate}
          >
            <Plus size={16} />
            <span className="hide-xs">Manual</span>
          </button>

          <button
            id="btn-header-scan"
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onOpenScanner}
          >
            <Camera size={16} />
            <span>Escanear</span>
          </button>
        </nav>
      </div>
    </header>
  );
}
