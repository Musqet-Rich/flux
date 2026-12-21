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

const candidate = /(?<![\p{L}\p{M}\p{N}\p{Cf}_.~/-])~?\/[^\s`"‘“”<>[\]{}]+/gu;
// Anchored so a long run of dots is not rescanned from each of its characters.
const trailing = /(?<![.,;:!?])[.,;:!?]+$/u;
// A file's extension: a dot, then letters and digits with at least one letter, so `v1.2` has
// none.
const extension = String.raw`\.\p{N}*\p{L}[\p{L}\p{N}]*`;
// A `:12`, `:12:3` or `#part` straight after an extension points into the file: it stays in the
// link's text but not in its target. Without an extension before it, it is the name's.
const locator = new RegExp(String.raw`(?<=${extension})(?:(?::\d+)+|#[\p{L}\p{N}_-]*)$`, 'u');
const possessive = new RegExp(String.raw`(?<=${extension})['’]s$`, 'u');

const count = (text: string, char: string): number => text.split(char).length - 1;

// What is the prose's, not the name's, off the end, until none is left: sentence punctuation, a
// `)` closing a bracket opened before the path, a closing `'` or `’`, and a `'s` after an
// extension. Brackets and quotes inside a name stay; a name that itself ends in `'` loses it.
// A loop, with the brackets counted once, since agent output can end a path in thousands.
const tidy = (token: string): string => {
  let t = token;
  let unclosed = count(t, ')') - count(t, '(');
  for (let before = ''; before !== t;) {
    before = t;
    t = t.replace(trailing, '').replace(possessive, '');
    if (/['’]$/u.test(t)) t = t.slice(0, -1);
    else if (t.endsWith(')') && unclosed > 0) {
      t = t.slice(0, -1);
      unclosed -= 1;
    }
  }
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

// A span with a space in it is a command, not a name with spaces, when it has shell syntax or
// an option, a word with an extension before a space, or neither an extension nor a `/` at its
// end.
const command = new RegExp(
  String.raw`[<>|;$*]|\s-+\p{L}|${extension}\s|\s~?\/|^(?!.*(?:${extension}|\/)$)`,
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
