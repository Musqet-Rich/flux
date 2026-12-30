import { expect, test } from 'vitest';

import { terminalAsks } from './terminal-asks.ts';

const { params, results, longestCommand } = terminalAsks;
const session = 'boxA-boxA_boxA-boxA_01-s1';

test('a command is asked for by an id of the app, in a session or on the box itself', () => {
  const isRun = params['terminal.run'];
  expect(isRun({ id: 'r1', session, command: 'ls' })).toBe(true);
  expect(isRun({ id: 'r1', command: 'ls' })).toBe(true);
  expect(isRun({ command: 'ls' })).toBe(false);
  expect(isRun({ id: 'r1', session: '/home/somewhere', command: 'ls' })).toBe(false);
});

test('a command has something in it, and is not endless', () => {
  const isRun = params['terminal.run'];
  expect(isRun({ id: 'r1', command: '' })).toBe(false);
  expect(isRun({ id: 'r1', command: 'x'.repeat(longestCommand) })).toBe(true);
  expect(isRun({ id: 'r1', command: 'x'.repeat(longestCommand + 1) })).toBe(false);
});

test('an answer may hold nothing new, and says how the command ended once it has', () => {
  const isRead = results['terminal.read'];
  expect(isRead({ text: '' })).toBe(true);
  expect(isRead({ text: 'a', end: { code: 0, signal: null } })).toBe(true);
  expect(isRead({ text: '', end: { code: null, signal: 'SIGKILL', why: 'late' } })).toBe(true);
  expect(isRead({ text: '', end: { code: 0 } })).toBe(false);
  expect(isRead({ text: '', end: { code: 0, signal: null, why: 'bored' } })).toBe(false);
});
