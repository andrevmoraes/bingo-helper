import { useEffect, useState, type ChangeEvent } from 'react';
import { CheckCircle2, Download, HardDrive, Upload, X } from 'lucide-react';
import type { BingoCard, WinMode } from '../types/bingo';
import { exportStateAsJson, parsePersistedPayload, type PersistedState } from '../utils/storage';

interface BackupModalProps {
  cards: BingoCard[];
  calledNumbers: number[];
  winModes: WinMode[];
  soundEnabled: boolean;
  onRestoreState: (state: PersistedState) => void;
  onClose: () => void;
}

export function BackupModal({
  cards,
  calledNumbers,
  winModes,
  soundEnabled,
  onRestoreState,
  onClose,
}: BackupModalProps) {
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const handleExport = () => {
    const json = exportStateAsJson({ cards, calledNumbers, winModes, soundEnabled });
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateTag = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `bingo-helper-backup-${dateTag}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage({ kind: 'ok', text: 'Backup baixado com suas cartelas e números sorteados.' });
  };

  const handleImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const restored = parsePersistedPayload(text);
      if (!restored) {
        setMessage({ kind: 'err', text: 'Arquivo inválido. Selecione um backup .json do Bingo Helper.' });
        return;
      }
      onRestoreState(restored);
      setMessage({
        kind: 'ok',
        text: `Restaurado: ${restored.cards.length} cartela(s) e ${restored.calledNumbers.length} número(s).`,
      });
    } catch {
      setMessage({ kind: 'err', text: 'Não foi possível ler o arquivo selecionado.' });
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="backup-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-dialog" style={{ maxWidth: 480 }}>
        <div className="modal-header">
          <div>
            <h2 id="backup-modal-title">Dados Salvos no Aparelho</h2>
            <p className="modal-subtitle">
              Suas cartelas e números ficam salvos automaticamente no navegador.
            </p>
          </div>
          <button
            id="btn-close-backup"
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onClose}
            aria-label="Fechar"
          >
            <X size={20} />
          </button>
        </div>

        <div className="modal-body">
          <div className="backup-status-card">
            <HardDrive size={20} />
            <div>
              <strong>Salvamento automático ativo</strong>
              <p>
                {cards.length} {cards.length === 1 ? 'cartela' : 'cartelas'} e{' '}
                {calledNumbers.length} {calledNumbers.length === 1 ? 'número cantado' : 'números cantados'}{' '}
                preservados mesmo ao recarregar a página ou atualizar o site.
              </p>
            </div>
          </div>

          <div className="backup-actions-stack">
            <button
              id="btn-export-backup"
              type="button"
              className="btn btn-secondary"
              onClick={handleExport}
            >
              <Download size={17} />
              <span>Exportar Backup (.json)</span>
            </button>

            <label htmlFor="input-import-backup" className="btn btn-secondary">
              <Upload size={17} />
              <span>Importar Backup (.json)</span>
            </label>
            <input
              id="input-import-backup"
              type="file"
              accept="application/json,.json"
              onChange={handleImport}
              style={{ display: 'none' }}
            />
          </div>

          {message && (
            <div
              className={`validation-summary ${message.kind === 'ok' ? 'ok' : 'err'}`}
              role="status"
            >
              <CheckCircle2 size={16} />
              <span>{message.text}</span>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <span className="cards-meta">Compatível com atualizações futuras</span>
          <button type="button" className="btn btn-dark" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
