import type { FoundPart } from './search-text.ts';

// What an app is shown of a text in which something was found (2-messages-versions, 2.4).

// In UTF-16 units.
const longest = 200;
// What stands before the first word that was found.
const lead = 40;

const isInPair = (text: string, at: number): boolean =>
  /^[\uDC00-\uDFFF]/u.test(text.slice(at, at + 1));

// Where a piece of the text can begin or end, so that no letter is cut in two.
const edge = (text: string, at: number): number => (isInPair(text, at) ? at - 1 : at);

// After the space before this place, if one is near.
const wordStart = (text: string, at: number): number => {
  if (at <= 0) return 0;
  const space = text.slice(at, at + lead / 2).search(/\s/u);
  return space === -1 ? edge(text, at) : at + space + 1;
};

// A short piece of a text, with the words that were found in it, and where they are.
export const searchPiece = (
  text: string,
  found: readonly FoundPart[],
): { text: string; found: FoundPart[] } => {
  const first = found[0]?.at ?? 0;
  const start = Math.min(first, wordStart(text, first - lead));
  const end = edge(text, Math.min(text.length, start + longest));
  const [before, after] = [start > 0 ? '…' : '', end < text.length ? '…' : ''];
  // One sign for one sign, so that the places stay.
  const piece = text.slice(start, end).replaceAll(/[\s\p{Cc}]/gu, ' ');
  return {
    text: `${before}${piece}${after}`,
    found: found
      .filter(({ at }) => at < end)
      .map(({ at, length }) => ({
        at: at - start + before.length,
        length: Math.min(length, end - at),
      })),
  };
};
