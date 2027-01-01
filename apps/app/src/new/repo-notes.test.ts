import type { BoxRepo } from '@flux/protocol';
import { expect, test } from 'vitest';

import { repoNotes } from './repo-notes.ts';

const harbour = { box: 'harbour', name: 'Harbour', isAwake: true };
const web: BoxRepo = {
  repo: { remote: 'example.com/team/web' },
  folder: 'web',
  branch: 'main',
};
const there = { is: 'there' as const, repos: [web], isCut: false };

test('a list that is there and whole needs no word', () => {
  expect(repoNotes.ofList(there, harbour)).toEqual([]);
});

test('what holds nobody up is in the menu', () => {
  expect(repoNotes.ofList({ is: 'asking' }, harbour)).toEqual([
    { text: 'Looking for the repos on Harbour.', at: 'menu' },
  ]);
  const [empty] = repoNotes.ofList({ ...there, repos: [] }, harbour);
  expect(empty).toMatchObject({ at: 'menu' });
  expect(empty).not.toHaveProperty('mark');
});

test('that some may be missing is in the menu, and a mark at the choice says so', () => {
  expect(repoNotes.ofList({ ...there, isCut: true }, harbour)).toEqual([
    {
      text: 'Flux did not get through all folders, so there may be repos that are not listed. One with a remote can be named by its address.',
      at: 'menu',
      mark: 'there may be more repos',
    },
  ]);
});

test('what went wrong is on the screen', () => {
  expect(repoNotes.ofList({ is: 'failed', code: 'unknown' }, harbour)).toMatchObject([
    { at: 'screen', mark: 'the repos cannot be listed' },
  ]);
  expect(repoNotes.ofList(there, { ...harbour, isAwake: false })).toMatchObject([{ at: 'screen' }]);
  expect(repoNotes.ofOld('Harbour')).toMatchObject([{ at: 'screen' }]);
});

test('where it starts, and what does not come along, is in the menu', () => {
  const { repo } = web;
  const chosen = { choice: { is: 'listed', repo }, repo, branch: '', isOffered: true } as const;
  const notes = repoNotes.ofStart(chosen, [web]);
  expect(notes.map(({ at }) => at)).toEqual(['menu', 'menu']);
  expect(notes[0]?.text).toContain('from the latest main');
  expect(notes[1]?.text).toContain('such as .env');
});
