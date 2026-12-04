import { recordingPatterns } from './recording-patterns.ts';
import { scrubConnectors } from './scrub-connectors.ts';

// The mechanical scrub every captured recording goes through before it is committed
// (engineering.md § Testing). It is a pure function of the text and the options: the same
// capture always scrubs to the same bytes. It never introduces a quote or a backslash, so JSON
// stays JSON. What it removes:
//   - claude.ai connectors and their tools, renamed `Connector<n>` / `tool<n>`;
//   - the capturing user's home directory and any other `/Users/<name>` or `/home/<name>`
//     (and Claude Code's `-Users-<name>` folder spelling), made `/home/user`;
//   - the capturing user's login name as a word (an `ls -l` owner column), made `user`;
//   - each extra word or phrase (an organisation name, a repository owner), case kept, made
//     `acme`, longest first;
//   - email addresses and credential shapes.
// Session ids and other non-secret ids are left alone: tests depend on them.

export interface ScrubOptions {
  // os.homedir() on the capturing box.
  home: string;
  // os.userInfo().username on the capturing box.
  user: string;
  // Extra words to remove, from local configuration (never committed).
  words: readonly string[];
}

const escape = (literal: string): string => literal.replaceAll(/[$()*+.?[\\\]^{|}]/gu, '\\$&');

const wordPattern = (word: string): RegExp =>
  new RegExp(`(?<![A-Za-z0-9])${escape(word)}(?![A-Za-z0-9])`, 'giu');

// Keeps the case of the word it replaces: `ACME`, `Acme` or `acme`.
const caseLike = (found: string, replacement: string): string => {
  if (found.length > 1 && found === found.toUpperCase()) return replacement.toUpperCase();
  const first = found.charAt(0);
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }
  return replacement;
};

const scrubHomes = (text: string, home: string): string => {
  const { placeholderHome, homeSlashed, homeDashed } = recordingPatterns;
  const out = home.length > 1 ? text.replaceAll(home, placeholderHome) : text;
  return out
    .replaceAll(homeSlashed(), placeholderHome)
    .replaceAll(homeDashed(), placeholderHome.replaceAll('/', '-'));
};

const scrubWords = (text: string, options: ScrubOptions): string => {
  let out = text;
  if (options.user !== '' && options.user !== recordingPatterns.placeholderUser) {
    out = out.replaceAll(wordPattern(options.user), recordingPatterns.placeholderUser);
  }
  // Longest first, so a phrase such as `name-person` goes whole before its `name` alone would.
  const words = options.words
    .map((w) => w.trim())
    .filter((w) => w !== '')
    .toSorted((a, b) => b.length - a.length);
  for (const word of words) {
    out = out.replaceAll(wordPattern(word), (found) =>
      caseLike(found, recordingPatterns.placeholderWord),
    );
  }
  return out;
};

const scrubSecrets = (text: string): string => {
  const { placeholderEmail, placeholderSecret, email, tokenShapes, authField } = recordingPatterns;
  let out = text.replaceAll(email(), placeholderEmail);
  for (const pattern of tokenShapes()) out = out.replaceAll(pattern, placeholderSecret);
  return out.replaceAll(authField(), (_whole, key: string) => key + placeholderSecret);
};

export const scrubRecording = (text: string, options: ScrubOptions): string =>
  scrubSecrets(scrubWords(scrubHomes(scrubConnectors(text), options.home), options));
