// How words are looked for in a text (2-messages-versions, 2.4). A box and an app do it in the same
// way, so that both find the same, and what somebody typed is never anything but words.
//
// Capitals, accents and other ways to write the same letter do not matter. A word is found where one
// begins with it. Chinese, Japanese, Thai and a few others have no spaces between words, so what is
// typed in them is found anywhere.

export interface FoundPart {
  // In UTF-16 units, from the start of the text.
  at: number;
  length: number;
}

// Text as it is compared, and where each of its units came from.
interface Folded {
  text: string;
  from: readonly number[] | undefined;
}

const unspaced =
  '\\p{sc=Han}\\p{sc=Hiragana}\\p{sc=Katakana}\\u30FC\\p{sc=Thai}\\p{sc=Lao}\\p{sc=Khmer}\\p{sc=Myanmar}';
const spaced = `(?:(?![${unspaced}])[\\p{L}\\p{N}\\p{M}])`;
const runs = new RegExp(`(?<bare>[${unspaced}]+)|${spaced}+`, 'gu');
const isInWord = new RegExp(`^${spaced}$`, 'u');
const isBare = new RegExp(`^[${unspaced}]`, 'u');
const plain = /^[\0-\u007F]*$/u;
// Accents, and what turns one Japanese sound into another.
const accents = /[\u0300-\u036F\u3099\u309A]/gu;

// The longest that is told apart, as a text may hold a whole file in one word.
const longest = 64;
// So many of the words that were typed are looked for.
const most = 16;

const foldOne = (letter: string): string =>
  letter
    .normalize('NFKD')
    .replaceAll(accents, '')
    .toUpperCase()
    .toLowerCase()
    .normalize('NFKD')
    .replaceAll(accents, '');

const fold = (text: string): Folded => {
  if (plain.test(text)) return { text: text.toLowerCase(), from: undefined };
  const known = new Map<string, string>();
  const from: number[] = [];
  const all: string[] = [];
  let at = 0;
  for (const letter of text) {
    const folded = known.get(letter) ?? foldOne(letter);
    known.set(letter, folded);
    all.push(folded);
    for (let unit = 0; unit < folded.length; unit += 1) from.push(at);
    at += letter.length;
  }
  return { text: all.join(''), from };
};

const cut = (word: string): string =>
  word.length <= longest ? word : word.slice(0, longest).replace(/[\uD800-\uDBFF]$/u, '');

// The words of what somebody typed, each once. None if it has no letter and no number in it.
const words = (typed: string): string[] => {
  const all = [...fold(typed).text.matchAll(runs)].map(([word]) => cut(word));
  return [...new Set(all)].slice(0, most);
};

// Whether a word may be found anywhere, and not only where one begins.
const isAnywhere = (word: string): boolean => isBare.test(word);

// Every run of letters in a text, each once, folded.
const runsOf = (text: string): string[] => [
  ...new Set([...fold(text).text.matchAll(runs)].map(([run]) => run)),
];

const before = (text: string, at: number): string => {
  const last = text.codePointAt(at - 2) ?? 0;
  return at > 1 && last > 0xff_ff ? text.slice(at - 2, at) : text.slice(Math.max(0, at - 1), at);
};

// Where a word is, at most `count` times.
const placesOf = (text: string, word: string, count: number): number[] => {
  const places: number[] = [];
  for (let at = text.indexOf(word); at !== -1; at = text.indexOf(word, at + word.length)) {
    if (places.length === count) break;
    if (isAnywhere(word) || !isInWord.test(before(text, at))) places.push(at);
  }
  return places;
};

// Where these words are in a text, from first to last, or nothing if one of them is not in it.
const partsIn = (text: string, wanted: readonly string[], count = 20): FoundPart[] | undefined => {
  const folded = fold(text);
  const all = wanted.map((word) =>
    placesOf(folded.text, word, count).map((at) => [at, at + word.length] as const),
  );
  if (wanted.length === 0 || all.some(({ length }) => length === 0)) return undefined;
  const origin = (at: number): number => folded.from?.[at] ?? (folded.from ? text.length : at);
  const parts = all
    .flat()
    .map(([start, end]) => ({ at: origin(start), end: Math.max(origin(end), origin(end - 1) + 1) }))
    .toSorted((a, b) => a.at - b.at || b.end - a.end);
  const apart = parts.filter(
    ({ at }, index) => index === 0 || parts.slice(0, index).every(({ end }) => end <= at),
  );
  return apart.slice(0, count).map(({ at, end }) => ({ at, length: end - at }));
};

export const searchText: {
  words: typeof words;
  isAnywhere: typeof isAnywhere;
  runsOf: typeof runsOf;
  partsIn: typeof partsIn;
} = { words, isAnywhere, runsOf, partsIn };
