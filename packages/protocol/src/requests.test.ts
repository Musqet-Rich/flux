import { expect, test } from 'vitest';

import golden from './golden/requests.json' with { type: 'json' };
import type { Method } from './requests.ts';
import { requests } from './requests.ts';

const log = 'boxA-boxA_boxA-boxA_01.run1';

test.each(golden.requests)('$name', ({ method, params, result }) => {
  expect(requests.has(method)).toBe(true);
  expect(requests.isParams(method as Method, params)).toBe(true);
  expect(requests.isResult(method as Method, result)).toBe(true);
  expect(requests.isParams(method as Method, null)).toBe(false);
  expect(requests.isResult(method as Method, null)).toBe(false);
});

test('there is an example of every method, and an unknown one is told', () => {
  const named = new Set(golden.requests.map(({ method }) => method));
  expect([...named].toSorted()).toEqual([...requests.all].toSorted());
  expect(requests.has('poll.open')).toBe(false);
  expect(requests.has('constructor')).toBe(false);
});

test('what a side holds is a number for each log', () => {
  expect(requests.isParams('log.have', { logs: { [log]: 0 } })).toBe(true);
  expect(requests.isParams('log.have', { logs: { [log]: -1 } })).toBe(false);
  expect(requests.isParams('log.have', { logs: { x: 1 } })).toBe(false);
  expect(requests.isParams('log.have', JSON.parse('{"logs":{"__proto__":1}}'))).toBe(false);
  expect(requests.isParams('log.have', { logs: [] })).toBe(false);
});

test('a command is not sent without its arguments', () => {
  const command = { id: 'c1', to: 'boxA-boxA_boxA-boxA_01', name: 'box.update', until: 5 };
  expect(requests.isParams('command.send', { ...command, args: {} })).toBe(true);
  expect(requests.isParams('command.send', command)).toBe(false);
});

test('only values that no box has to act on are set', () => {
  const change = { body: {}, stamp: null };
  expect(requests.isParams('value.set', { ...change, kind: 'account' })).toBe(true);
  expect(requests.isParams('value.set', { ...change, kind: 'session.owner' })).toBe(false);
  expect(requests.isParams('value.set', { kind: 'account', body: {} })).toBe(false);
});

// Such an answer is a bad one without `before`, and the app has to see to that. The oldest golden
// example of a page, `the end of a session`, lacks it for the same reason.
test('a page is not asked here for its queue, as the guard does not know the question', () => {
  const page = { entries: [], seen: {}, older: false };
  expect(requests.isResult('session.page', page)).toBe(true);
  expect(requests.isResult('session.page', { ...page, queue: null })).toBe(false);
});

test('what goes beside a page is exact entries, and an older box says nothing of it', () => {
  const page = { entries: [], seen: {}, older: false, queue: [] };
  expect(requests.isResult('session.page', { ...page, beside: ['{}'] })).toBe(true);
  expect(requests.isResult('session.page', { ...page, beside: ['{}'], besideCut: true })).toBe(
    true,
  );
  expect(requests.isResult('session.page', { ...page, beside: [{}] })).toBe(false);
  expect(requests.isResult('session.page', { ...page, besideCut: 'yes' })).toBe(false);
});

const row = {
  session: 'boxA-boxA_boxA-boxA_01-s1',
  agent: 'claude',
  title: 'One',
  owner: 'boxA-boxA_boxA-boxA_01',
  term: 1,
  queued: 0,
  active: 1,
};

test('a row that makes no sense is left out and given beside it, and the others stay as they came', () => {
  const later = { ...row, title: 'Two', glow: 'a field of a later version' };
  const sessions = [row, { ...row, owner: 7 }, later, null, 'row'];
  expect(requests.readResult('sessions.list', { sessions, glow: 1 })).toEqual({
    result: { sessions: [row, later], glow: 1 },
    leftOut: [{ ...row, owner: 7 }, null, 'row'],
  });
  expect(requests.readResult('sessions.list', { sessions: [null] })).toEqual({
    result: { sessions: [] },
    leftOut: [null],
  });
  // To send one is still wrong.
  expect(requests.isResult('sessions.list', { sessions })).toBe(false);
});

test.each([null, [], {}, { sessions: null }, { sessions: { 0: row } }])(
  'a list of sessions that is no list is no answer: %j',
  (value) => {
    expect(requests.readResult('sessions.list', value)).toBeUndefined();
  },
);

test.each(golden.requests)('$name is read as it is', ({ method, result }) => {
  expect(requests.readResult(method as Method, result)).toEqual({ result, leftOut: [] });
  expect(requests.readResult(method as Method, null)).toBeUndefined();
});

test('a box that makes no sense is left out and given beside it, and the values stand', () => {
  const good = { box: row.owner, awake: true };
  expect(
    requests.readResult('values.list', { entries: ['a'], boxes: [{ box: 7 }, good, null] }),
  ).toEqual({ result: { entries: ['a'], boxes: [good] }, leftOut: [{ box: 7 }, null] });
  expect(requests.readResult('values.list', { entries: ['a'], boxes: 'none' })).toBeUndefined();
  expect(requests.readResult('values.list', { entries: [7], boxes: [good] })).toBeUndefined();
});

test('a repo that makes no sense is left out and given beside it, and the others stand', () => {
  const good = { repo: { remote: 'example.com/team/web' }, folder: '/code/web' };
  const bad = { ...good, repo: { remote: 7 } };
  expect(requests.readResult('box.repos', { repos: [bad, good], cut: true })).toEqual({
    result: { repos: [good], cut: true },
    leftOut: [bad],
  });
});

test('nothing is left out of any other answer', () => {
  expect(requests.readResult('search', { hits: [], sessions: [null] })).toEqual({
    result: { hits: [], sessions: [null] },
    leftOut: [],
  });
});
