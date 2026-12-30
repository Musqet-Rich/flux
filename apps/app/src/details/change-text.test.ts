import type { ChangedFile } from '@flux/protocol';
import { expect, test } from 'vitest';

import { changeText } from './change-text.ts';

const file = (more: Partial<ChangedFile> = {}): ChangedFile => ({
  path: 'a.ts',
  kind: 'changed',
  ...more,
});

test.each<[Partial<ChangedFile>, string]>([
  [{}, ''],
  [{ kind: 'added' }, 'New'],
  [{ kind: 'deleted', type: 'link' }, 'Deleted, a link'],
  [{ kind: 'renamed', was: 'b.ts' }, 'Renamed from b.ts'],
  [{ type: 'repo' }, 'a repo in this one'],
])('says what a file is: %j', (more, said) => {
  expect(changeText.about(file(more))).toBe(said);
});

test.each<[Partial<ChangedFile>, string]>([
  [{ added: 1, removed: 0 }, '1 line added, 0 lines taken away'],
  [{ binary: true }, 'No lines to show'],
  [{}, 'Not counted'],
])('says how many lines: %j', (more, said) => {
  expect(changeText.count(file(more))).toBe(said);
});

test.each<[Partial<ChangedFile>, string]>([
  [{ type: 'repo' }, 'What has changed inside a repo in this one is not shown.'],
  [{ binary: true }, 'There are no lines to show of this file.'],
  [{ kind: 'renamed' }, 'Only its name is another.'],
  [{}, 'None of its lines has changed.'],
  [{ kind: 'added' }, 'This file is empty.'],
])('says why there are no lines: %j', (more, said) => {
  expect(changeText.noLines(file(more))).toBe(said);
});

test('says when a list is cut, and when git may name files that are the same', () => {
  expect(changeText.listLimits({ files: [file()] })).toEqual([]);
  expect(changeText.listLimits({ files: [file()], cut: true, filtered: true })).toEqual([
    'There are more files than the 1 shown here.',
    'Files kept by Git LFS may be listed though they are the same.',
  ]);
});

test.each([
  ['no_repo', '', 'No repo, so nothing to compare.'],
  ['no_folder', '', 'The folder of this session is not on its box: not yet, or no longer.'],
  ['away', '', 'Its box is asleep or cannot be reached. This shows once it is there again.'],
  ['unsupported', '', 'Flux on its box is too old to show this. Update it there.'],
  ['too_slow', '', 'git took too long on its box.'],
  ['failed', 'git is not there', 'Its box says: git is not there'],
  ['failed', '', 'This could not be loaded: its box had a fault.'],
  ['later', 'x', 'This could not be loaded: for a reason this app does not know.'],
])('says why there is no answer: %s %s', (code, text, said) => {
  expect(changeText.why({ code, text })).toBe(said);
});
