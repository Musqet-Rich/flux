import { expect, test } from 'vitest';

import type { GivenLine } from './given-line.ts';
import { hashOf } from './hash-of.ts';
import { matchHistory } from './match-history.ts';

const given = (id: string, text: string): GivenLine => ({ line: 'given', id, hash: hashOf(text) });
const read = (id: string, text: string, at: number): GivenLine => ({
  line: 'read',
  id,
  hash: hashOf(text),
  at,
});
const entry = (text: string, timestamp: number): string =>
  `${JSON.stringify({ type: 'message', message: { role: 'user', content: [{ type: 'text', text }], timestamp } })}\n`;

const header = `${JSON.stringify({ type: 'session', cwd: '/work' })}\n`;
const answer = `${JSON.stringify({ type: 'message', message: { role: 'assistant', content: [] } })}\n`;

interface Case {
  readonly what: string;
  readonly lines: readonly GivenLine[];
  readonly kept: string;
  readonly read: readonly string[];
  readonly doubtful?: true;
}

const cases: readonly Case[] = [
  { what: 'nothing was given', lines: [], kept: header, read: [] },
  {
    what: 'one was read and Pi said so',
    lines: [given('a', '/fruit plum'), read('a', 'Say plum twice.', 1)],
    kept: entry('Say plum twice.', 1) + answer,
    read: ['a'],
  },
  {
    what: 'Pi said it reads one and was gone before it wrote that down',
    lines: [given('a', 'one'), read('a', 'one', 1)],
    kept: header,
    read: [],
  },
  {
    what: 'one was read just before it was gone, and one was not',
    lines: [given('a', 'one'), given('b', 'two')],
    kept: entry('one', 1),
    read: ['a'],
  },
  {
    what: 'two have the same words and one was read',
    lines: [given('a', 'same'), given('b', 'same')],
    kept: entry('same', 1),
    read: ['a'],
  },
  {
    what: 'the first of the same words was read, dropped as the second and given again',
    lines: [
      given('a', 'same'),
      read('a', 'same', 1),
      given('b', 'same'),
      { line: 'dropped', id: 'b' },
      given('c', 'same'),
    ],
    kept: entry('same', 1) + entry('same', 2),
    read: ['a', 'c'],
  },
  {
    what: 'one was dropped',
    lines: [given('a', 'one'), { line: 'dropped', id: 'a' }],
    kept: header,
    read: [],
  },
  {
    what: 'one was a command, which is in no history',
    lines: [given('a', '/ask'), { line: 'done', id: 'a' }],
    kept: '',
    read: ['a'],
  },
  {
    what: 'other words are there while one is open',
    lines: [given('a', '/fruit plum')],
    kept: entry('Say plum twice.', 1),
    read: [],
    doubtful: true,
  },
  {
    what: 'an extension of the person sent one while one is open',
    lines: [{ line: 'other', hash: hashOf('theirs'), at: 1 }, given('a', 'one')],
    kept: entry('theirs', 1),
    read: [],
  },
  {
    what: 'the last line is cut off while one is open',
    lines: [given('a', 'one')],
    kept: `${header}{"type":"mess`,
    read: [],
    doubtful: true,
  },
  {
    what: 'the last line is cut off and none is open',
    lines: [given('a', 'one'), read('a', 'one', 1)],
    kept: `${entry('one', 1)}{"type":"mess`,
    read: ['a'],
  },
];

test.each(cases)('what was read when $what', ({ lines, kept, read: ids, doubtful = false }) => {
  expect(matchHistory(lines, kept)).toEqual({ read: new Set(ids), doubtful });
});
