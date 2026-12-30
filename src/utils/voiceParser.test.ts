import { describe, expect, it } from 'vitest';
import { parseBingoVoiceTranscript } from './voiceParser';

describe('parseBingoVoiceTranscript', () => {
  it('parses digits, letters, and Portuguese spoken numbers cleanly', () => {
    expect(parseBingoVoiceTranscript('B 12')).toEqual([
      { number: 12, letter: 'B', confidence: 'high', hasBingoCue: true },
    ]);

    expect(parseBingoVoiceTranscript('letra G cinquenta e quatro')).toEqual([
      { number: 54, letter: 'G', confidence: 'high', hasBingoCue: true },
    ]);

    expect(parseBingoVoiceTranscript('setenta e cinco')).toEqual([
      { number: 75, letter: 'O', confidence: 'high', hasBingoCue: false },
    ]);

    expect(parseBingoVoiceTranscript('bola sete')).toEqual([
      { number: 7, letter: 'B', confidence: 'high', hasBingoCue: true },
    ]);
  });

  it('deduplicates Brazilian caller digit-spelling echoes (e.g. 34, 3 e 4)', () => {
    const res = parseBingoVoiceTranscript('trinta e quatro, três e quatro');
    expect(res.map((r) => r.number)).toEqual([34]);
  });

  it('filters out everyday table conversation (money, food, time, long chatter)', () => {
    expect(parseBingoVoiceTranscript('me traz 2 pastéis e 15 reais')).toEqual([]);
    expect(parseBingoVoiceTranscript('daqui a 10 minutos a gente vai embora')).toEqual([]);
    expect(parseBingoVoiceTranscript('comprei 3 cartelas por 20 reais')).toEqual([]);
    expect(
      parseBingoVoiceTranscript('ontem eu falei com meu primo e ele disse que eram 18 horas')
    ).toEqual([]);
  });
});
