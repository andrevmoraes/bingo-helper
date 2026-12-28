let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function playTone(freq: number, duration: number, startOffset = 0, gainPeak = 0.08, type: OscillatorType = 'sine') {
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.001, now);
  gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(now);
  osc.stop(now + duration + 0.02);
}

/** Tactile stamp confirmation when a called number matches one or more cards */
export function playMatchSound(): void {
  playTone(587.33, 0.11, 0, 0.08, 'triangle'); // D5
  playTone(880.0, 0.16, 0.07, 0.09, 'sine'); // A5
}

/** Subtle neutral click when a called number is recorded without a match */
export function playMissSound(): void {
  playTone(320, 0.08, 0, 0.04, 'sine');
}

/** Celebratory ascending chime when a card completes BINGO */
export function playBingoSound(): void {
  const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 E5 G5 C6
  notes.forEach((freq, idx) => {
    playTone(freq, 0.28, idx * 0.09, 0.1, 'triangle');
  });
}
