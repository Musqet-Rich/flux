// Finds paths into the daemon's shared folder (ADR 0063 § 9.3) in a run of agent text, so the
// renderer can draw each as a link to that file. Display only: the text is cut into runs and
// put back unchanged, a link's text being exactly the characters the agent wrote.
//
// A candidate is an absolute path (`/…`) or a home one (`~/…`) that starts a word, up to the
// next space or quote or bracket, less any sentence punctuation at its end. It is a shared path
// when it lies under the root once `~` is the box's home: the root itself or a path below it with
// no empty, `.`, `..` or `.git` segment (the daemon refuses `.git`). A `:12` or `#part` on
// the end is left in the link's text but not in its target. A path ending in `/` (or the root) is a folder; anything else
// is taken as a file, since the text cannot say which it is.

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

const candidate = /(?<![\p{L}\p{N}_.~/-])~?\/[^\s`'"<>()[\]{}]+/gu;
const trailing = /[.,;:!?]+$/u;
// A `:line[:column]` or `#anchor` after a file name points into the file, not at another one.
const locator = /(?::\d+)+$|#[^/]*$/u;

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
  if (segments.some((s) => s === '' || s === '.' || s === '..' || s === '.git')) return null;
  return { path: segments.join('/'), dir };
};

// The whole of `text` as one target, or null: what a code span is checked with.
const match = (text: string, place: SharedPlace): SharedTarget | null => {
  const token = text.trim();
  return /^~?\//u.test(token) && !/\s/u.test(token) ? resolve(token, place) : null;
};

// `text` cut into plain runs and shared-path runs; joining every run's text gives `text` back.
const split = (text: string, place: SharedPlace): TextRun[] => {
  const runs: TextRun[] = [];
  let from = 0;
  for (const found of text.matchAll(candidate)) {
    const token = found[0].replace(trailing, '');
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
