import type { ChangedFile, Requests } from '@flux/protocol';

import { reasonOf } from '../chat/reason-of.ts';
import type { WhyNot } from '../hooks/useReading.ts';

const kinds: ReadonlyMap<string, string> = new Map([
  ['added', 'New'],
  ['deleted', 'Deleted'],
]);
const types: ReadonlyMap<string, string> = new Map([
  ['link', 'a link'],
  ['repo', 'a repo in this one'],
]);

const lines = (count: number): string => `${String(count)} ${count === 1 ? 'line' : 'lines'}`;

// What there is to say of a file but for its name and its lines. Nothing if it was only changed.
const about = ({ kind, was, type }: ChangedFile): string => {
  const said = [
    was === undefined ? kinds.get(kind) : `Renamed from ${was}`,
    type && types.get(type),
  ];
  return said.filter((one) => one !== undefined).join(', ');
};

// How many lines, for a screen reader, or why there is no number.
const count = ({ added, removed, binary }: ChangedFile): string => {
  if (binary === true) return 'No lines to show';
  if (added === undefined || removed === undefined) return 'Not counted';
  return `${lines(added)} added, ${lines(removed)} taken away`;
};

// Why a file that did change has no line of it to show. A repo may say of a text that it has none.
const noLines = ({ kind, type, binary }: ChangedFile): string => {
  if (type === 'repo') return 'What has changed inside a repo in this one is not shown.';
  if (binary === true) return 'There are no lines to show of this file.';
  if (kind === 'renamed') return 'Only its name is another.';
  return kind === 'changed' ? 'None of its lines has changed.' : 'This file is empty.';
};

const listLimits = ({ files, cut, filtered }: Requests['diff.list']['result']): string[] => [
  ...(cut === true ? [`There are more files than the ${String(files.length)} shown here.`] : []),
  ...(filtered === true ? ['Files kept by Git LFS may be listed though they are the same.'] : []),
];

const reasons: ReadonlyMap<string, string> = new Map([
  ['no_repo', 'No repo, so nothing to compare.'],
  ['no_folder', 'The folder of this session is not on its box: not yet, or no longer.'],
  ['away', 'Its box is asleep or cannot be reached. This shows once it is there again.'],
  ['unsupported', 'Flux on its box is too old to show this. Update it there.'],
  ['too_slow', 'git took too long on its box.'],
]);

const why = ({ code, text }: WhyNot): string =>
  reasons.get(code) ??
  (code === 'failed' && text !== ''
    ? `Its box says: ${text}`
    : `This could not be loaded: ${reasonOf(code)}.`);

export const changeText: {
  about: typeof about;
  count: typeof count;
  noLines: typeof noLines;
  listLimits: typeof listLimits;
  why: typeof why;
} = { about, count, noLines, listLimits, why };
