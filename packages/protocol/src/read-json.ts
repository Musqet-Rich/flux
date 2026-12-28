import { guards } from './guards.ts';
import { limits } from './limits.ts';

// Why a text was refused. The names are for logs and tests; nothing of the text is in them.
export type Refusal =
  | 'not_text'
  | 'too_long'
  | 'bad_unicode'
  | 'too_deep'
  | 'bad_number'
  | 'bad_json'
  | 'duplicate_key'
  | 'bad_shape';

export type Reading<T> = { ok: true; value: T } | { ok: false; refusal: Refusal };

const fitsIn = (text: string, maxBytes: number): boolean =>
  text.length <= maxBytes &&
  // One UTF-16 unit is at most three bytes, so most texts need no counting.
  (text.length * 3 <= maxBytes || new TextEncoder().encode(text).length <= maxBytes);

// The position of the quote that closes the string opened at `open`, or the end of a broken text.
const closingQuote = (text: string, open: number): number => {
  let at = open;
  for (;;) {
    at = text.indexOf('"', at + 1);
    if (at === -1) return text.length;
    let slashes = 0;
    while (text[at - 1 - slashes] === '\\') slashes += 1;
    if (slashes % 2 === 0) return at;
  }
};

const inNumber = /[-+.\deE]/u;

// Whether a double holds what was written. `JSON.parse` turns 1e999 into Infinity, 1e-999 into 0
// and rounds long numbers, so a field carried into a new version would silently change.
const isExact = (token: string): boolean => {
  const value = Number(token);
  const [digits = ''] = token.split(/e/iu);
  if (value === 0) return !/[1-9]/u.test(digits);
  return Number.isFinite(value) && (digits.length <= 15 || String(value) === token);
};

// `text` is the exact text that `data` was read from.
export interface JsonText {
  text: string;
  data: unknown;
}

interface Scan {
  refusal?: Refusal;
  keys: number;
}

// Looks over the text before anything is built from it. Broken JSON may pass here;
// `JSON.parse` finds it afterwards.
const scan = (text: string): Scan => {
  let depth = 0;
  let keys = 0;
  for (let at = 0; at < text.length; at += 1) {
    const char = text.charAt(at);
    if (char === '"') {
      at = closingQuote(text, at);
    } else if (char === ':') {
      keys += 1;
    } else if (char === '{' || char === '[') {
      depth += 1;
      if (depth > limits.depth) return { refusal: 'too_deep', keys };
    } else if (char === '}' || char === ']') {
      depth -= 1;
    } else if (char === '-' || (char >= '0' && char <= '9')) {
      let end = at + 1;
      while (inNumber.test(text.charAt(end))) end += 1;
      if (!isExact(text.slice(at, end))) return { refusal: 'bad_number', keys };
      at = end - 1;
    }
  }
  return { keys };
};

const countKeys = (value: unknown): number => {
  if (typeof value !== 'object' || value === null) return 0;
  const inside = Object.values(value).reduce<number>((sum, one) => sum + countKeys(one), 0);
  return guards.isRecord(value) ? inside + Object.keys(value).length : inside;
};

const parse = (text: string): { value: unknown } | undefined => {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return undefined;
  }
};

// The one way untrusted text becomes data. It never throws. A text that comes through has one
// meaning: no name twice in a record (JSON.parse would keep the last), and no number that changes
// when it is written again. Everything Flux writes with JSON.stringify comes through.
export const readJson = (input: unknown, maxBytes: number): Reading<JsonText> => {
  if (typeof input !== 'string') return { ok: false, refusal: 'not_text' };
  if (!fitsIn(input, maxBytes)) return { ok: false, refusal: 'too_long' };
  // Half a surrogate pair becomes another character when it is stored, so the exact text is lost.
  // The escape \ud800 inside a string is fine: that is plain ASCII.
  if (!input.isWellFormed()) return { ok: false, refusal: 'bad_unicode' };
  const { refusal, keys } = scan(input);
  if (refusal !== undefined) return { ok: false, refusal };
  const parsed = parse(input);
  if (parsed === undefined) return { ok: false, refusal: 'bad_json' };
  if (countKeys(parsed.value) !== keys) return { ok: false, refusal: 'duplicate_key' };
  return { ok: true, value: { text: input, data: parsed.value } };
};
