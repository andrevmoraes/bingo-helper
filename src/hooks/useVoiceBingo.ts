import { useCallback, useEffect, useRef, useState } from 'react';
import { parseBingoVoiceTranscript, type ParsedVoiceCandidate } from '../utils/voiceParser';

export type VoiceMode = 'confirm' | 'auto';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
  confidence: number;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

interface WakeLockSentinelLike {
  release: () => Promise<void>;
}

interface UseVoiceBingoOptions {
  mode: VoiceMode;
  calledSet: ReadonlySet<number>;
  onAutoCall: (num: number) => void;
}

export interface UseVoiceBingoReturn {
  isSupported: boolean;
  isListening: boolean;
  voiceError: string | null;
  lastTranscript: string;
  pendingSuggestion: ParsedVoiceCandidate | null;
  toggleListening: () => void;
  stopListening: () => void;
  confirmSuggestion: () => void;
  dismissSuggestion: () => void;
}

/**
 * Manages browser-native Web Speech API (pt-BR) with automatic silence-restart,
 * Wake Lock screen keep-alive, local conversation filtering, and 1-tap Confirm vs Auto modes.
 */
export function useVoiceBingo({
  mode,
  calledSet,
  onAutoCall,
}: UseVoiceBingoOptions): UseVoiceBingoReturn {
  const isSupported = getSpeechRecognitionCtor() !== null;

  const [isListening, setIsListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [lastTranscript, setLastTranscript] = useState('');
  const [pendingSuggestion, setPendingSuggestion] = useState<ParsedVoiceCandidate | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const shouldKeepListeningRef = useRef(false);
  const restartTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinelLike | null>(null);
  const recentHeardMapRef = useRef<Map<number, number>>(new Map());

  // Always keep latest callbacks/state in refs to avoid restarting recognition on every call
  const modeRef = useRef(mode);
  const calledSetRef = useRef(calledSet);
  const onAutoCallRef = useRef(onAutoCall);

  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    calledSetRef.current = calledSet;
  }, [calledSet]);

  useEffect(() => {
    onAutoCallRef.current = onAutoCall;
  }, [onAutoCall]);

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, []);

  const acquireWakeLock = useCallback(async () => {
    try {
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<WakeLockSentinelLike> };
      };
      if (nav.wakeLock && !wakeLockRef.current) {
        wakeLockRef.current = await nav.wakeLock.request('screen');
      }
    } catch {
      // Wake lock is an optional enhancement
    }
  }, []);

  const stopListening = useCallback(() => {
    shouldKeepListeningRef.current = false;
    if (restartTimerRef.current !== null) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    if (recognitionRef.current) {
      recognitionRef.current.onend = null;
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore already stopped error
      }
      recognitionRef.current = null;
    }
    releaseWakeLock();
    setIsListening(false);
  }, [releaseWakeLock]);

  const startRecognitionInstance = useCallback(() => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setVoiceError('Reconhecimento de voz não disponível neste navegador (use Chrome no Android).');
      return;
    }

    const rec = new Ctor();
    rec.lang = 'pt-BR';
    rec.continuous = true;
    rec.interimResults = false;
    rec.maxAlternatives = 1;

    rec.onstart = () => {
      setIsListening(true);
      setVoiceError(null);
    };

    rec.onresult = (event) => {
      const now = Date.now();

      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (!res.isFinal) continue;

        const transcript = (res[0]?.transcript ?? '').trim();
        if (!transcript) continue;
        setLastTranscript(transcript);

        const candidates = parseBingoVoiceTranscript(transcript);
        for (const cand of candidates) {
          // Ignore numbers already marked in the round or heard within the last 6 seconds
          if (calledSetRef.current.has(cand.number)) continue;
          const prevHeard = recentHeardMapRef.current.get(cand.number) ?? 0;
          if (now - prevHeard < 6000) continue;
          recentHeardMapRef.current.set(cand.number, now);

          if (modeRef.current === 'auto') {
            // In Auto mode, only auto-mark high-confidence bingo calls (filtering chatter!)
            if (cand.confidence === 'high') {
              onAutoCallRef.current(cand.number);
            } else {
              setPendingSuggestion(cand);
            }
          } else {
            // Mode 1 (Confirm): surface crisp 1-tap suggestion banner
            setPendingSuggestion(cand);
          }
        }
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        setVoiceError('Permissão do microfone negada. Libere o microfone no navegador.');
        stopListening();
      } else if (event.error === 'audio-capture') {
        setVoiceError('Nenhum microfone disponível neste aparelho.');
        stopListening();
      }
      // 'no-speech' and 'network' recover cleanly on auto-restart
    };

    rec.onend = () => {
      if (shouldKeepListeningRef.current) {
        restartTimerRef.current = window.setTimeout(() => {
          if (shouldKeepListeningRef.current) {
            try {
              rec.start();
            } catch {
              startRecognitionInstance();
            }
          }
        }, 250);
      } else {
        setIsListening(false);
      }
    };

    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      setVoiceError('Não foi possível iniciar o microfone. Tente novamente.');
      stopListening();
    }
  }, [stopListening]);

  const toggleListening = useCallback(() => {
    if (shouldKeepListeningRef.current || isListening) {
      stopListening();
    } else {
      setVoiceError(null);
      setPendingSuggestion(null);
      shouldKeepListeningRef.current = true;
      void acquireWakeLock();
      startRecognitionInstance();
    }
  }, [isListening, stopListening, acquireWakeLock, startRecognitionInstance]);

  const confirmSuggestion = useCallback(() => {
    if (!pendingSuggestion) return;
    const num = pendingSuggestion.number;
    setPendingSuggestion(null);
    onAutoCallRef.current(num);
  }, [pendingSuggestion]);

  const dismissSuggestion = useCallback(() => {
    setPendingSuggestion(null);
  }, []);

  useEffect(() => {
    return () => {
      stopListening();
    };
  }, [stopListening]);

  return {
    isSupported,
    isListening,
    voiceError,
    lastTranscript,
    pendingSuggestion,
    toggleListening,
    stopListening,
    confirmSuggestion,
    dismissSuggestion,
  };
}
