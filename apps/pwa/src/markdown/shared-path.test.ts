import { expect, test } from 'vitest';

import type { SharedPlace } from './shared-path.ts';
import { sharedPath } from './shared-path.ts';

const place: SharedPlace = { root: '/home/op/.flux/files', home: '/home/op' };

const joined = (text: string): string =>
  sharedPath
    .split(text, place)
    .map((r) => r.text)
    .join('');

test('an absolute or home path under the root is a target; joining the runs gives the text back', () => {
  const text = 'See /home/op/.flux/files/out/r.md, and ~/.flux/files/a.pdf.';
  const runs = sharedPath.split(text, place);
  expect(runs).toEqual([
    { text: 'See ' },
    { text: '/home/op/.flux/files/out/r.md', target: { path: 'out/r.md', dir: false } },
    { text: ', and ' },
    { text: '~/.flux/files/a.pdf', target: { path: 'a.pdf', dir: false } },
    { text: '.' },
  ]);
  expect(joined(text)).toBe(text);
});

test('the root and a trailing slash are folders', () => {
  expect(sharedPath.match('~/.flux/files', place)).toEqual({ path: '', dir: true });
  expect(sharedPath.match('/home/op/.flux/files/', place)).toEqual({ path: '', dir: true });
  expect(sharedPath.match('~/.flux/files/out/', place)).toEqual({ path: 'out', dir: true });
});

test('a path outside the root, or escaping it, stays plain text', () => {
  for (const text of [
    '/home/op/.flux/filesx/a.md',
    '/home/op/code/a.md',
    '/home/op/.flux/files/../secrets',
    '/home/op/.flux/files/a/./b',
    '/home/op/.flux/files//a',
    'x/home/op/.flux/files/a.md',
    'https://example.com/home/op/.flux/files/a.md',
  ]) {
    const runs = sharedPath.split(text, place);
    expect(runs.some((r) => 'target' in r)).toBe(false);
    expect(joined(text)).toBe(text);
  }
});

test('a home path needs the box home; a root with a trailing slash still matches', () => {
  expect(sharedPath.match('~/.flux/files/a.md', { ...place, home: null })).toBeNull();
  const slashed = { root: '/srv/files/', home: null };
  expect(sharedPath.match('/srv/files/a.md', slashed)).toEqual({ path: 'a.md', dir: false });
});

test('a code span matches only when it is one path, spaces around trimmed', () => {
  expect(sharedPath.match(' ~/.flux/files/a.md ', place)).toEqual({ path: 'a.md', dir: false });
  expect(sharedPath.match('cat ~/.flux/files/a.md', place)).toBeNull();
  expect(sharedPath.match('~/.flux/files/a b.md', place)).toBeNull();
});

test('text with no path is one plain run, empty text included', () => {
  expect(sharedPath.split('nothing here', place)).toEqual([{ text: 'nothing here' }]);
  expect(sharedPath.split('', place)).toEqual([{ text: '' }]);
});

test('a :line or #part stays in the link text but not its target', () => {
  const text = 'At ~/.flux/files/a.md:12:3 and ~/.flux/files/b.md#usage.';
  expect(sharedPath.split(text, place)).toEqual([
    { text: 'At ' },
    { text: '~/.flux/files/a.md:12:3', target: { path: 'a.md', dir: false } },
    { text: ' and ' },
    { text: '~/.flux/files/b.md#usage', target: { path: 'b.md', dir: false } },
    { text: '.' },
  ]);
});

test('a .git path, or one starting inside a non-ASCII word, is not linked', () => {
  for (const text of ['~/.flux/files/.git/config', 'é/home/op/.flux/files/a.md']) {
    expect(sharedPath.split(text, place)).toEqual([{ text }]);
  }
});
