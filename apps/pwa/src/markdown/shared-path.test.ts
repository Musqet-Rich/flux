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

test('a code span matches only when it is one path, spaces in a name included', () => {
  expect(sharedPath.match(' ~/.flux/files/a.md ', place)).toEqual({ path: 'a.md', dir: false });
  expect(sharedPath.match('cat ~/.flux/files/a.md', place)).toBeNull();
  expect(sharedPath.match('~/.flux/files/a.md ~/.flux/files/b.md', place)).toBeNull();
  expect(sharedPath.match('~/.flux/files/report (final).md', place)).toEqual({
    path: 'report (final).md',
    dir: false,
  });
  expect(sharedPath.match('~/.flux/files/a.md:12', place)).toEqual({ path: 'a.md', dir: false });
});

test('a code span that is a command stays plain', () => {
  for (const text of [
    '~/.flux/files/deploy.sh staging',
    '~/.flux/files/out.txt > log',
    '~/.flux/files/run.sh a.md',
    '~/.flux/files/run.sh -v',
    '~/.flux/files/x && y.md',
    '~/.flux/files/run -- x.md',
    '~/.flux/files/run -1 x.md',
  ]) {
    expect(sharedPath.match(text, place)).toBeNull();
  }
});

test('a code span of a name with a spaced dash, an ampersand or a spaced folder links', () => {
  const names = ['report - final.md', 'Tom & Jerry.mp4', 'Q4 reports/'];
  expect(names.map((n) => sharedPath.match(`~/.flux/files/${n}`, place))).toEqual([
    { path: 'report - final.md', dir: false },
    { path: 'Tom & Jerry.mp4', dir: false },
    { path: 'Q4 reports', dir: true },
  ]);
});

test('tens of thousands of closing marks after a path end it, in one walk', () => {
  for (const tail of ["')", ".'", '!’', '.)']) {
    const text = `~/.flux/files/a.md${tail.repeat(20_000)}`;
    // A walk that rescanned the token per mark took seconds here.
    const started = performance.now();
    expect(targets(text)).toEqual(['a.md']);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(joined(text)).toBe(text);
  }
});

test('a closing ’ ends the path; one before a letter is the name’s', () => {
  expect(targets('~/.flux/files/a.md’—then ~/.flux/files/b.md’:12 ~/.flux/files/c.md’s')).toEqual([
    'a.md',
    'b.md',
    'c.md',
  ]);
});

test('a ’ before a digit stays in the name', () => {
  expect(targets('~/.flux/files/’90s.md and ~/.flux/files/rock’n’roll’99.md')).toEqual([
    '’90s.md',
    'rock’n’roll’99.md',
  ]);
});

test('text with no path is one plain run, empty text included', () => {
  expect(sharedPath.split('nothing here', place)).toEqual([{ text: 'nothing here' }]);
  expect(sharedPath.split('', place)).toEqual([{ text: '' }]);
});

const targets = (text: string): string[] =>
  sharedPath.split(text, place).flatMap((r) => ('target' in r ? [r.target.path] : []));

test('a :line or #part after an extension stays in the link text but not its target', () => {
  const text = 'At ~/.flux/files/a.md:12:3 and ~/.flux/files/b.md#usage.';
  expect(sharedPath.split(text, place)).toEqual([
    { text: 'At ' },
    { text: '~/.flux/files/a.md:12:3', target: { path: 'a.md', dir: false } },
    { text: ' and ' },
    { text: '~/.flux/files/b.md#usage', target: { path: 'b.md', dir: false } },
    { text: '.' },
  ]);
  expect(targets('~/.flux/files/issue#42.md ~/.flux/files/build_10:30')).toEqual([
    'issue#42.md',
    'build_10:30',
  ]);
  expect(targets('~/.flux/files/v1.2:80')).toEqual(['v1.2:80']);
});

test('brackets and quotes inside a name stay; ones around the path do not', () => {
  expect(targets("~/.flux/files/report(final).md and ~/.flux/files/it's.md")).toEqual([
    'report(final).md',
    "it's.md",
  ]);
  const text = "(see ~/.flux/files/a(1).md) or '~/.flux/files/b.md'.";
  expect(targets(text)).toEqual(['a(1).md', 'b.md']);
  expect(joined(text)).toBe(text);
  const prose = [
    "'look in ~/.flux/files/c.pdf'",
    "~/.flux/files/d.txt's size",
    "'(~/.flux/files/e.txt)'",
    '‘~/.flux/files/f.txt’',
    '~/.flux/files/Kim’s.md',
  ].join(' ');
  expect(targets(prose)).toEqual(['c.pdf', 'd.txt', 'e.txt', 'f.txt', 'Kim’s.md']);
  expect(joined(prose)).toBe(prose);
});

test('a .git path in any case, or one inside a word, is not linked', () => {
  for (const text of [
    '~/.flux/files/.git/config',
    '~/.flux/files/.GIT/config',
    'é/home/op/.flux/files/a.md',
    'e\u0301/home/op/.flux/files/a.md',
    'a\u200D/home/op/.flux/files/a.md',
  ]) {
    expect(sharedPath.split(text, place)).toEqual([{ text }]);
  }
});
