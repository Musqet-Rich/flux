import { cutText } from '../cut-text.ts';

const most = 200;

// Words that are to stand in one line of the session list, as plain text (1-log, 3.3).
export const oneRow = {
  // The last are signs that turn the writing round, also of what stands beside it.
  flat: (text: string): string =>
    text.replaceAll(/[\p{Cc}\s\u202A-\u202E\u2066-\u2069]+/gu, ' ').trim(),
  cut: (text: string): string => (text.length > most ? `${cutText(text, most - 1)}…` : text),
};
