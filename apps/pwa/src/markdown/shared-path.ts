// Finds paths into the daemon's shared folder (ADR 0063 § 9.3) in a run of agent text, so the
// renderer can draw each as a link to that file. Display only: the text is cut into runs and
// put back unchanged, a link's text being exactly the characters the agent wrote.
//
// A candidate is an absolute path (`/…`) or a home one (`~/…`) that starts a word, up to the
// next space, double quote, or angle, square or curly bracket, less what `tidy` takes off its
// end. It is a shared path when it lies under the root once `~` is the box's home: the root
// itself or a path below it with no empty, `.`, `..` or `.git` segment (the daemon refuses
// `.git`). A `:12` or `#part` after an extension stays in the link's text, not its target. A
// path ending in `/` (or the root) is a folder; anything else is taken as a file, since the
// text cannot say which it is (the Shared view opens a folder named like a file as the folder).

export interface SharedTarget {
  // From the root, `''` for the root itself.
  path: string;
  dir: boolean;
}

export type TextRun = { text: string } | { text: string; target: SharedTarget };

export interface SharedPlace {
  root: string;
  home: string | null;
}

const candidate = /(?<![\p{L}\p{M}\p{N}\p{Cf}_.~/-])~?\/[^\s`"<>[\]{}]+/gu;
const trailing = /[.,;:!?]+$/u;
// A `:12`, `:12:3` or `#part` straight after a file's extension points into the file: it stays
// in the link's text but not in its target. Without an extension before it, it is the name's.
const locator = /(?<=\.[\p{L}\p{N}]+)(?:(?::\d+)+|#[\p{L}\p{N}_-]*)$/u;

const count = (text: string, char: string): number => text.split(char).length - 1;

// Sentence punctuation at the end is not the name's, nor a `)` closing a bracket opened before
// the path, nor a `'` closing a quote opened before it; brackets and quotes inside a name stay.
const tidy = (token: string, quoted: boolean): string => {
  const t = token.replace(trailing, '');
  if (t.endsWith(')') && count(t, ')') > count(t, '(')) return tidy(t.slice(0, -1), quoted);
  if (quoted && t.endsWith("'")) return tidy(t.slice(0, -1), false);
  return t;
};

const trimRoot = (root: string): string => (root.length > 1 ? root.replace(/\/+$/u, '') : root);

const resolve = (token: string, place: SharedPlace): SharedTarget | null => {
  const home = place.home === null ? null : trimRoot(place.home);
  if (token.startsWith('~') && home === null) return null;
  const full = token.startsWith('~') ? `${home ?? ''}${token.slice(1)}` : token;
  const root = trimRoot(place.root);
  if (full === root || full === `${root}/`) return { path: '', dir: true };
  if (!full.startsWith(`${root}/`)) return null;
  const rest = full.slice(root.length + 1);
  const dir = rest.endsWith('/');
  const segments = (dir ? rest.slice(0, -1) : rest).split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..' || s.toLowerCase() === '.git'))
    return null;
  return { path: segments.join('/'), dir };
};

// The whole of `text` as one target, or null: what a code span is checked with. A span sets a
// path apart, so a name with spaces is one, but not a span with a second path after a space.
const match = (text: string, place: SharedPlace): SharedTarget | null => {
  const token = text.trim();
  if (!/^~?\//u.test(token) || /\s~?\//u.test(token)) return null;
  return resolve(token.replace(locator, ''), place);
};

// `text` cut into plain runs and shared-path runs; joining every run's text gives `text` back.
const split = (text: string, place: SharedPlace): TextRun[] => {
  const runs: TextRun[] = [];
  let from = 0;
  for (const found of text.matchAll(candidate)) {
    const token = tidy(found[0], text[found.index - 1] === "'");
    const target = resolve(token.replace(locator, ''), place);
    if (target === null) continue;
    if (found.index > from) runs.push({ text: text.slice(from, found.index) });
    runs.push({ text: token, target });
    from = found.index + token.length;
  }
  if (from < text.length || runs.length === 0) runs.push({ text: text.slice(from) });
  return runs;
};

export const sharedPath: { match: typeof match; split: typeof split } = { match, split };
