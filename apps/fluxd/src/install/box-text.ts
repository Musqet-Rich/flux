import { boxWords } from './box-words.ts';
import type { BoxThere } from './look-at-box.ts';
import type { Unsaved } from './unsaved-work.ts';

const most = 20;

// A name can hold anything, also what a terminal would obey.
const visible = (text: string): string => text.replaceAll(/\p{C}/gu, '?');

const upTo = (lines: readonly string[]): string[] =>
  lines.length <= most
    ? [...lines]
    : [...lines.slice(0, most), `  and ${String(lines.length - most)} more`];

const unsavedLines = (unsaved: readonly Unsaved[]): string[] =>
  upTo(unsaved.map(({ folder, why }) => `  ${visible(folder)}: ${why}`));

const namesOf = (names: readonly string[]): string => {
  const more = names.length > most ? ` and ${String(names.length - most)} more` : '';
  return `${visible(names.slice(0, most).join(', '))}${more}`;
};

// Why nothing is installed while a box is there, with the line for each way on. `line` gives the one that
// was typed with this word behind it.
const inTheWay = (
  { folder, names, unsaved, whyNotKept }: BoxThere,
  line: (word: string) => string,
): string =>
  [
    `There is a box in ${folder} already. Nothing was changed.`,
    `In it: ${namesOf(names)}`,
    ...(unsaved.length === 0 ? [] : ['Work that may be nowhere else:', ...unsavedLines(unsaved)]),
    '',
    ...(whyNotKept === undefined
      ? ['To go on with this box:', `  ${line(boxWords.keep)}`]
      : [`This fluxd cannot go on with it: ${whyNotKept.says}.`]),
    'To set it aside and begin as a new one (nothing is deleted, and the worktrees stay where they are):',
    `  ${line(boxWords.aside)}`,
    ...(whyNotKept?.form === 'later' ? ['Or take the line of a later release.'] : []),
  ].join('\n');

// For a folder without a box, which a new one begins in.
const staying = ({ unsaved }: BoxThere): string =>
  ['These worktrees stay, with work that may be nowhere else:', ...unsavedLines(unsaved)].join(
    '\n',
  );

export const boxText = { inTheWay, staying } as const;
