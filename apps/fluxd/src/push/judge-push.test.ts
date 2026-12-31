import type { Notifications, SessionRow, SessionState } from '@flux/protocol';
import { expect, test } from 'vitest';

import { TURN } from '../../test/desk-in.ts';
import { pretendBrowser } from '../../test/pretend-browser.ts';
import { encryptPush } from './encrypt-push.ts';
import { judgePush } from './judge-push.ts';
import type { Whose } from './whose-it-is.ts';

const self = 'this-box'.padEnd(22, '_');
const since = 1_000_000;
const all: Notifications = { 'needs-you': true, idle: true, done: true };

const row = (state: Partial<SessionState> = {}, more: Partial<SessionRow> = {}): SessionRow => ({
  session: `${self}-one`,
  agent: 'claude',
  title: 'A title',
  owner: self,
  term: 1,
  state: {
    run: 'needs_you',
    since,
    doing: 'none',
    turn: { id: TURN, openedBy: 'message', how: 'finished' },
    ...state,
  },
  queued: 0,
  active: since,
  deleted: null,
  ...more,
});

const judge = (
  of: SessionRow,
  setting: Notifications = all,
  now = since,
  whose: Whose = 'operator',
): ReturnType<typeof judgePush> => judgePush(of, { self, since, whose, setting, now });

test('says which session it is and what that needs', () => {
  expect(judge(row({ why: 'question' }))).toEqual({
    title: 'A title',
    text: 'It asks you something.',
    tag: `${self}-one/${TURN}`,
    session: `${self}-one`,
  });
  expect(judge(row({ why: 'of a later version' }))).toMatchObject({ text: 'It needs you.' });
  expect(judge(row({ why: null, turn: null }))).toMatchObject({ tag: `${self}-one/` });
});

const finished = { run: 'finished' } as const;
const task = { background: [{ id: TURN, title: 'a task' }] };

const saying = (text: string): unknown => expect.objectContaining({ text });

test.each<[string, SessionRow, Notifications, unknown]>([
  ['needs you, as wanted', row(), { 'needs-you': true }, saying('It needs you.')],
  ['needs you, not wanted', row(), { idle: true, done: true }, 'nothing'],
  ['is finished', row(finished), all, saying('It has finished.')],
  ['is finished, only `idle` wanted', row(finished), { idle: true }, saying('Its turn is over.')],
  ['is finished, neither wanted', row(finished), { 'needs-you': true }, 'nothing'],
  ['has more to do', row(finished, { queued: 1 }), all, saying('Its turn is over.')],
  ['left something running', row({ ...finished, ...task }), { done: true }, 'nothing'],
  ['works', row({ run: 'working' }), all, 'nothing'],
  ['waits for an account', row({ run: 'waiting_for_account' }), all, 'nothing'],
  [
    'was stopped',
    row({ ...finished, turn: { id: TURN, openedBy: 'message', how: 'stopped' } }),
    all,
    'nothing',
  ],
])('a session that %s', (_, of, setting, text) => {
  expect(judge(of, setting)).toEqual(text);
});

test.each([
  ['of another box', row({}, { owner: 'another-box'.padEnd(22, '_') })],
  ['that is deleted', row({}, { deleted: since })],
  ['with no state', row({}, { state: null })],
  ['whose turn was seen since', row({}, { seen: TURN, stamps: { seen: since } })],
])('nothing about one %s', (_, of) => {
  expect(judge(of)).toBe('nothing');
});

test('one with a manager is for that one, and one with nobody above it tells only what it needs', () => {
  expect(judge(row(), all, since, 'manager')).toBe('nothing');
  expect(judge(row(), all, since, 'nobody')).toMatchObject({ text: 'It needs you.' });
  expect(judge(row(finished), all, since, 'nobody')).toBe('nothing');
  expect(judge(row(), { idle: true, done: true }, since, 'nobody')).toBe('nothing');
});

test('a turn seen before, or another turn seen, is no reason to say nothing', () => {
  expect(judge(row({}, { seen: TURN, stamps: { seen: since - 1 } }))).toMatchObject({
    text: 'It needs you.',
  });
  expect(judge(row({}, { seen: 'another', stamps: { seen: since } }))).toMatchObject({
    text: 'It needs you.',
  });
});

test('in quiet hours, what needs a person waits, and what does not is dropped', () => {
  const muted = { ...all, 'muted-until': since + 1 };
  expect(judge(row(), muted)).toBe('wait');
  expect(judge(row(finished), muted)).toBe('nothing');
  expect(judge(row(), muted, since + 1)).toMatchObject({ title: 'A title' });
});

test.each(['a', 'ü', '漢', '👩‍👩‍👧‍👦', '"', '\\', '\uD83D'])(
  'the longest title of %j fits into a message',
  (letter) => {
    const verdict = judge(row({ why: 'away' }, { title: letter.repeat(5000) }));
    const browser = pretendBrowser();
    const text = Buffer.from(JSON.stringify(verdict));
    const body = encryptPush({ ...browser, text, size: 2048 });
    expect(browser.read(body)).toEqual(verdict);
  },
);

test('a title is one line, and there is always one', () => {
  expect(judge(row({}, { title: ' a\n\tb\u0000 c ' }))).toMatchObject({ title: 'a b c' });
  expect(judge(row({}, { title: ' \n ' }))).toMatchObject({ title: 'A session' });
});

test('nothing of a report goes into a notification', () => {
  const report = { reportNeeds: 'operator', reportKind: 'done', reportStatus: 'Ready to ship.' };
  expect(judge(row({}, report))).toEqual(judge(row()));
});
