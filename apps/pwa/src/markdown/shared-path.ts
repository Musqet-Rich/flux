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
// text cannot say which it is (the Shared view shows a folder linked so as the folder, unless
// its name ends in `.md`, which is read as a file).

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

// `’` is an apostrophe inside a name (`Kim’s.md`) when a letter follows it, else a closing quote.
const candidate =
  /(?<![\p{L}\p{M}\p{N}\p{Cf}_.~/-])~?\/(?:[^\s`"‘’“”<>[\]{}]|’(?=[\p{L}\p{N}]))+/gu;
// A file's extension: a dot, then letters and digits with at least one letter, so `v1.2` has
// none.
const extension = String.raw`\.\p{N}*\p{L}[\p{L}\p{N}]*`;
// A `:12`, `:12:3` or `#part` straight after an extension points into the file: it stays in the
// link's text but not in its target. Without an extension before it, it is the name's.
const locator = new RegExp(String.raw`(?<=${extension})(?:(?::\d+)+|#[\p{L}\p{N}_-]*)$`, 'u');
const endsInExtension = new RegExp(String.raw`${extension}$`, 'u');
// How far back an extension is looked for before a `'s`: past any real one.
const extensionReach = 32;

const count = (text: string, char: string): number => text.split(char).length - 1;
const closing = new Set(['.', ',', ';', ':', '!', '?', "'", '’']);

// Whether `token` has an `'s` or `’s` just before `end`, after an extension.
const possessiveAt = (token: string, end: number): boolean =>
  token[end - 1] === 's' &&
  /['’]/u.test(token[end - 2] ?? '') &&
  endsInExtension.test(token.slice(Math.max(0, end - 2 - extensionReach), end - 2));

// What is the prose's, not the name's, off the end: sentence punctuation, a closing `'` or `’`,
// a `)` closing a bracket opened before the path, and an `'s` after an extension. Brackets and
// quotes inside a name stay; a name that itself ends in `'` loses it. One walk back from the
// end, the brackets counted once, since agent output can end a path in thousands of them.
const tidy = (token: string): string => {
  let end = token.length;
  let unclosed = count(token, ')') - count(token, '(');
  let more = true;
  while (more && end > 0) {
    const last = token[end - 1] ?? '';
    if (closing.has(last)) end -= 1;
    else if (last === ')' && unclosed > 0) {
      end -= 1;
      unclosed -= 1;
    } else if (possessiveAt(token, end)) end -= 2;
    else more = false;
  }
  return token.slice(0, end);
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

// A span with a space in it is a command, not a name with spaces, when it has shell syntax
// (`&&` but not a lone `&`) or an option (`-v`, `--`, but not a spaced ` - `), a word with an extension before a space, or neither an extension nor a `/` at its
// end.
const command = new RegExp(
  String.raw`[<>|;$*]|&&|\s--|\s-[\p{L}\p{N}]|${extension}\s|\s~?\/|^(?!.*(?:${extension}|\/)$)`,
  'u',
);

// The whole of `text` as one target, or null: what a code span is checked with. A span sets a
// path apart, so `~/files/report (final).md` is one name, but `~/files/run.sh staging` is not.
const match = (text: string, place: SharedPlace): SharedTarget | null => {
  const token = text.trim().replace(locator, '');
  if (!/^~?\//u.test(token) || (/\s/u.test(token) && command.test(token))) return null;
  return resolve(token, place);
};

// `text` cut into plain runs and shared-path runs; joining every run's text gives `text` back.
const split = (text: string, place: SharedPlace): TextRun[] => {
  const runs: TextRun[] = [];
  let from = 0;
  for (const found of text.matchAll(candidate)) {
    const token = tidy(found[0]);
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
