import { cutText } from '../cut-text.ts';

const most = 200;

// A line that begins something of its own: a title, an item of a list, a quote or a row of a table.
const begins = /^\s*(?:#{1,6}\s|[-*+>|]\s?|\d{1,9}[.)]\s)/u;
const fence = /^\s*(?:`{3}|~{3})/u;

// The text without code blocks, in pieces that belong together. A paragraph may have been broken
// into lines.
const pieces = (text: string): string[] => {
  const found: string[][] = [[]];
  let isCode = false;
  for (const line of text.split('\n')) {
    const isFence = fence.test(line);
    if (isFence) isCode = !isCode;
    if (isFence || isCode || line.trim() === '') found.push([]);
    else if (begins.test(line)) found.push([line.replace(begins, '')]);
    else found.at(-1)?.push(line);
  }
  return found.map((lines) => lines.join(' '));
};

// Signs that make words bold or slanted. One with a space on both sides is no such sign.
const signs = /(?<!\s)\*+|\*+(?!\s)|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu;

// What the chat would show of it, without the signs. What stands as code stays as it is, or a
// question about `*.log` would be one about `.log`. Each second part is that.
const plain = (text: string): string =>
  text
    .replaceAll(/!?\[(?<shown>[^[\]]{0,500})\]\([^()\s]{0,2000}\)/gu, '$<shown>')
    .split(/`+/u)
    .map((part, at) => (at % 2 === 1 ? part : part.replaceAll(signs, '')))
    .join('')
    // The last are signs that turn the writing round, also of what stands beside it.
    .replaceAll(/[\p{Cc}\s\u202A-\u202E\u2066-\u2069]+/gu, ' ')
    .trim();

// After its end comes a space and no small letter, so that "e.g. this" stays in one.
const sentences = (text: string): string[] =>
  text.split(/(?<=[.!?][)\]"'”’»]{0,3}) (?!\p{Ll})|(?<=[。！？])/u);

const asks = /[?？][)\]"'”’»]{0,3}$/u;

// The last sentence with a question mark at its end, as one line of plain text.
export const questionIn = (text: string): string | undefined => {
  const all = pieces(text).toReversed();
  for (const piece of all) {
    const found = sentences(plain(piece)).findLast((one) => asks.test(one));
    if (found === undefined) continue;
    return found.length > most ? `${cutText(found, most - 1)}…` : found;
  }
  return undefined;
};
