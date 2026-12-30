import { folderFiles } from '@flux/protocol';
import { expect, test } from 'vitest';

import { TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const session = `${network.workshop}-export`;

test('there is one of each kind, and a folder with more than a box lists', () => {
  const app = new TestApp();
  const { files } = app.ask('files.list', { session }, session);
  expect(files.map(({ name }) => name).slice(0, 4)).toEqual(['docs', 'odd', 'src', '.gitignore']);
  const { files: odd } = app.ask('files.list', { session, path: 'odd' }, session);
  expect(new Set([...files, ...odd].map(({ type }) => type))).toEqual(
    new Set(['folder', 'file', 'link', 'other']),
  );
  const many = app.ask('files.list', { session, path: 'odd/many' }, session);
  expect(many).toMatchObject({ cut: true });
  expect(many.files).toHaveLength(folderFiles.limits.names);
});

test('a file can be listed and gone, or too large', () => {
  const app = new TestApp();
  const code = (path: string): string | undefined =>
    app.code('files.read', { session, path, from: 0 }, session);
  expect(code('odd/gone.txt')).toBe('not_found');
  expect(code('odd/huge.iso')).toBe('too_much');
  expect(code('odd/pipe')).toBe('not_found');
});

test('one in no repo has files of its own, and one of another box is away', () => {
  const app = new TestApp();
  const { files } = app.ask('files.list', { session: `${network.harbour}-director` });
  expect(files.map(({ name }) => name)).toEqual(['sums', 'notes.md']);
  expect(app.code('files.list', { session })).toBe('away');
});

test('all sessions of a box share a folder, and what an agent gives is put in there under a free name', () => {
  const app = new TestApp();
  const box = network.harbour;
  const names = (path?: string): string[] =>
    app.ask('files.list', { box, path }).files.map(({ name }) => name);
  expect(names()).toContain('README.md');
  expect(names('march')).toEqual(['sums.csv']);
  const { data, version } = app.ask('files.read', { box, path: 'march/sums.csv', from: 0 });
  expect([atob(data).split('\n')[0], version]).toEqual(['part,price', 'made-up']);
  expect(app.code('files.read', { box, path: 'gone.txt', from: 0 })).toBe('not_found');
  expect(app.code('files.list', { box: network.workshop })).toBe('away');
});
