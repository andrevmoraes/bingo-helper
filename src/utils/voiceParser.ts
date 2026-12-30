import { getLetterForNumber } from './bingoLogic';
import type { BingoLetter } from '../types/bingo';

export interface ParsedVoiceCandidate {
  number: number;
  letter: BingoLetter;
  confidence: 'high' | 'medium';
  hasBingoCue: boolean;
}

const UNITS: Record<string, number> = {
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  meia: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
};

const TENS: Record<string, number> = {
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
};

const SPOKEN_LETTERS: Record<string, BingoLetter> = {
  b: 'B',
  be: 'B',
  i: 'I',
  n: 'N',
  ene: 'N',
  g: 'G',
  ge: 'G',
  o: 'O',
};

const BINGO_KEYWORDS = new Set([
  'bingo',
  'bola',
  'bolinha',
  'pedra',
  'numero',
  'letra',
  'saiu',
  'sorteado',
  'sorteada',
  'chamou',
  'agora',
  'proximo',
  'proxima',
  'coluna',
]);

/**
 * Words that strongly indicate everyday table conversation rather than a bingo call
 * when appearing right next to a number.
 */
const CONVERSATION_UNITS = new Set([
  'real',
  'reais',
  'conto',
  'contos',
  'pila',
  'pilas',
  'centavo',
  'centavos',
  'hora',
  'horas',
  'minuto',
  'minutos',
  'segundo',
  'segundos',
  'dia',
  'dias',
  'mes',
  'meses',
  'ano',
  'anos',
  'vez',
  'vezes',
  'pessoa',
  'pessoas',
  'gente',
  'cartela',
  'cartelas',
  'rodada',
  'rodadas',
  'ponto',
  'pontos',
  'metro',
  'metros',
  'quilo',
  'quilos',
  'litro',
  'litros',
  'copo',
  'copos',
  'garrafa',
  'garrafas',
  'lata',
  'latas',
  'cerveja',
  'cervejas',
  'chopp',
  'agua',
  'refri',
  'refrigerante',
  'pastel',
  'pasteis',
  'salgado',
  'salgados',
  'espetinho',
  'espetinhos',
  'porcao',
  'porcoes',
  'cadeira',
  'cadeiras',
  'mesa',
  'mesas',
  'ficha',
  'fichas',
  'premio',
  'premios',
  'porcento',
  'mil',
  'cem',
  'cento',
]);

const CONVERSATION_PREFIXES = new Set([
  'r$',
  'custa',
  'custou',
  'paguei',
  'pagar',
  'troco',
  'faltam',
  'falta',
  'comprei',
  'peguei',
  'traz',
  'trazer',
  'manda',
  'mandar',
  'daqui',
  'faz',
  'tinha',
  'tenho',
]);

function normalizeText(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/([a-z])(\d)/g, '$1 $2')
    .replace(/(\d)([a-z])/g, '$1 $2')
    .replace(/[^a-z0-9\s$]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

interface RawMatch {
  value: number;
  tokenStart: number;
  tokenEnd: number;
  precedingLetter: BingoLetter | null;
}

/**
 * Extracts bingo number candidates (1..75) from Portuguese speech transcripts
 * while locally filtering out table conversation (money, time, food, long chatter)
 * and Brazilian caller digit-echo repetitions (e.g. "trinta e quatro, três e quatro" -> 34).
 */
export function parseBingoVoiceTranscript(rawTranscript: string): ParsedVoiceCandidate[] {
  const normalized = normalizeText(rawTranscript);
  if (!normalized) return [];

  const tokens = normalized.split(' ');
  const hasGlobalBingoKeyword = tokens.some((t) => BINGO_KEYWORDS.has(t));

  const matches: RawMatch[] = [];
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];
    const prevTok = i > 0 ? tokens[i - 1] : '';
    const prevPrevTok = i > 1 ? tokens[i - 2] : '';

    const precedingLetter =
      SPOKEN_LETTERS[prevTok] ??
      (prevTok === 'de' || prevTok === 'numero' ? SPOKEN_LETTERS[prevPrevTok] ?? null : null);

    // Case 1: Pure numeric token (e.g. "42", "07")
    if (/^\d{1,3}$/.test(tok)) {
      const val = parseInt(tok, 10);
      if (val >= 1 && val <= 75) {
        matches.push({ value: val, tokenStart: i, tokenEnd: i, precedingLetter });
      }
      i++;
      continue;
    }

    // Case 2: Compound tens in Portuguese ("vinte e quatro", "setenta e cinco", "quarenta")
    if (tok in TENS) {
      const base = TENS[tok];
      let endIdx = i;
      let val = base;

      if (i + 2 < tokens.length && tokens[i + 1] === 'e' && tokens[i + 2] in UNITS) {
        const unit = UNITS[tokens[i + 2]];
        if (unit >= 1 && unit <= 9) {
          val = base + unit;
          endIdx = i + 2;
        }
      } else if (i + 1 < tokens.length && tokens[i + 1] in UNITS) {
        const unit = UNITS[tokens[i + 1]];
        if (unit >= 1 && unit <= 9) {
          val = base + unit;
          endIdx = i + 1;
        }
      }

      if (val >= 1 && val <= 75) {
        matches.push({ value: val, tokenStart: i, tokenEnd: endIdx, precedingLetter });
      }
      i = endIdx + 1;
      continue;
    }

    // Case 3: Units / teens ("sete", "quatorze", "dezenove")
    if (tok in UNITS) {
      const val = UNITS[tok];
      if (val >= 1 && val <= 75) {
        matches.push({ value: val, tokenStart: i, tokenEnd: i, precedingLetter });
      }
      i++;
      continue;
    }

    i++;
  }

  if (matches.length === 0) return [];

  // Deduplicate Brazilian caller digit-spelling echoes:
  // e.g. "quarenta e dois, quatro e dois" -> matches [42, 4, 2] -> keep only 42!
  const filteredEchoes: RawMatch[] = [];
  for (let mIdx = 0; mIdx < matches.length; mIdx++) {
    const cur = matches[mIdx];
    filteredEchoes.push(cur);

    if (cur.value >= 10 && mIdx + 2 < matches.length) {
      const d1 = Math.floor(cur.value / 10);
      const d2 = cur.value % 10;
      const next1 = matches[mIdx + 1];
      const next2 = matches[mIdx + 2];
      const closeEnough =
        next1.tokenStart - cur.tokenEnd <= 3 && next2.tokenStart - next1.tokenEnd <= 2;

      if (closeEnough && next1.value === d1 && next2.value === d2) {
        mIdx += 2; // Skip the echoed individual digits
      }
    }
  }

  const results: ParsedVoiceCandidate[] = [];
  const seen = new Set<number>();

  for (const m of filteredEchoes) {
    if (seen.has(m.value)) continue;

    const after1 = tokens[m.tokenEnd + 1] ?? '';
    const after2 = tokens[m.tokenEnd + 2] ?? '';
    const before1 = tokens[m.tokenStart - 1] ?? '';
    const before2 = tokens[m.tokenStart - 2] ?? '';

    const expectedLetter = getLetterForNumber(m.value);
    if (!expectedLetter) continue;

    const letterMatchesColumn = m.precedingLetter === expectedLetter;
    const hasLocalBingoWord =
      BINGO_KEYWORDS.has(before1) ||
      BINGO_KEYWORDS.has(before2) ||
      BINGO_KEYWORDS.has(after1) ||
      letterMatchesColumn ||
      m.precedingLetter !== null;
    const hasBingoCue = hasLocalBingoWord || hasGlobalBingoKeyword;

    // Reject clear table conversation (money, time, food, quantities)
    const followedByConversationUnit =
      CONVERSATION_UNITS.has(after1) ||
      (after1 === 'de' && CONVERSATION_UNITS.has(after2));
    const precededByConversationVerb =
      CONVERSATION_PREFIXES.has(before1) || CONVERSATION_PREFIXES.has(before2);

    if (followedByConversationUnit && !letterMatchesColumn) {
      continue;
    }

    if (precededByConversationVerb && !hasBingoCue) {
      continue;
    }

    // Reject numbers buried inside long conversational sentences without any bingo cue
    if (tokens.length > 7 && !hasBingoCue) {
      continue;
    }

    // Single word "um"/"uma" in casual speech ("uma coisa", "um pouco") is very noisy without a bingo cue
    if (m.value === 1 && !hasBingoCue && tokens.length > 2) {
      continue;
    }

    const isShortPunchy = tokens.length <= 4;
    const confidence: 'high' | 'medium' =
      hasBingoCue || (isShortPunchy && !precededByConversationVerb) ? 'high' : 'medium';

    seen.add(m.value);
    results.push({
      number: m.value,
      letter: expectedLetter,
      confidence,
      hasBingoCue,
    });
  }

  return results;
}
