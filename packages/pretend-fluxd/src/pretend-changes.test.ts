import { changedFiles } from '@flux/protocol';
import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const session = `${network.workshop}-export`;

test('there is a change of every kind, and all of it fits what a box sends', () => {
  const app = new TestApp();
  const { since, filtered, files } = app.ask('diff.list', { session }, session);
  expect(since).toBe('origin/main');
  expect(filtered).toBe(true);
  expect(new Set(files.map(({ kind }) => kind))).toEqual(
    new Set(['added', 'changed', 'deleted', 'renamed']),
  );
  const shown = files.map(({ path }) => app.ask('diff.file', { session, path }, session));
  const lines = shown.map(({ pieces }) => pieces.flatMap((piece) => piece.lines));
  expect(Math.max(...lines.map(({ length }) => length))).toBe(changedFiles.limits.lines);
  expect(Math.max(...lines.flat().map(({ length }) => length))).toBe(changedFiles.limits.line + 1);
  expect(shown.filter(({ cut }) => cut === true)).toHaveLength(1);
});

test('nothing has changed in some, and others are in no repo', () => {
  const app = new TestApp();
  const guide = `${network.harbour}-guide`;
  expect(app.ask('diff.list', { session: guide })).toEqual({ since: 'origin/main', files: [] });
  expect(app.code('diff.list', { session: `${network.harbour}-director` })).toBe('no_repo');
});

test('an app that does not say whose session it is gets no answer of another box', () => {
  expect(new TestApp().code('diff.list', { session })).toBe('away');
});
