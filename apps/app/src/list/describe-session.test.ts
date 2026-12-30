import type { SessionRow } from '@flux/protocol';
import { expect, test } from 'vitest';

import { madeRow, madeState, noon } from '../../test/made-row.ts';
import { describeSession } from './describe-session.ts';
import type { Standing } from './standing.ts';

const line = (standing: Standing, more: Partial<SessionRow> = {}): string =>
  describeSession(madeRow('one', more), standing, noon).line;
const needs = (why: string | null): Partial<SessionRow> => ({
  state: madeState({ run: 'needs_you', why }),
});

test('says why it needs someone, and just that it does for a reason we do not know', () => {
  expect(line('needs_you', needs('question'))).toBe('Has a question for you');
  expect(line('needs_you', needs('no_agent'))).toBe('Its box has nothing that can run its agent');
  expect(line('needs_you', needs('unusable_agent'))).toBe('The agent on its box cannot be used');
  expect(line('needs_you', needs('from_a_later_version'))).toBe('Needs you');
  expect(line('needs_you', needs('constructor'))).toBe('Needs you');
  expect(line('needs_you', needs(null))).toBe('Needs you');
});

test('says what it asks, in its own words if they are known', () => {
  const asks = needs('question');
  expect(line('needs_you', { ...asks, asks: 'Shall I <b>go on</b>?' })).toBe(
    'Shall I <b>go on</b>?',
  );
  expect(line('needs_you', { ...asks, asks: ' ' })).toBe('Has a question for you');
  expect(line('needs_you', { ...asks, asks: null })).toBe('Has a question for you');
  // It asked before, and now something else is wrong.
  expect(line('needs_you', { ...needs('failed'), asks: 'Old?' })).toBe('Its last turn failed');
});

test('says what it is doing, how it ended and when it comes back', () => {
  expect(line('starting', { state: null })).toBe('Waiting for its box');
  expect(line('working')).toBe('Working');
  expect(line('working', { state: madeState({ doing: 'stop' }) })).toBe('Stopping');
  expect(line('moving', { state: madeState({ doing: 'move' }) })).toBe('Moving to another box');
  expect(line('waiting')).toBe('Waiting for an account');
  expect(line('finished')).toBe('Finished');
  const turn = { id: 'turn-1', openedBy: 'message', how: 'stopped' } as const;
  expect(line('finished', { state: madeState({ turn }) })).toBe('Stopped');
  expect(line('settled')).toBe('Settled');
  const until = new Date(2026, 11, 29, 9).getTime();
  expect(line('snoozed', { place: { place: 'snoozed', until } })).toBe(
    'Back tomorrow at 09:00, or sooner if it needs you',
  );
});

const both = (how: 'stopped' | 'cut' | 'finished'): string[] => {
  const state = madeState({ turn: { id: 'turn-1', openedBy: 'message', how } });
  const words = describeSession(madeRow('one', { state }), 'finished', noon);
  return [words.line, words.standing];
};

test('one that is over is called the same in its row and on its own screen', () => {
  expect(both('stopped')).toEqual(['Stopped', 'Stopped']);
  expect(both('cut')).toEqual(['Cut off', 'Cut off']);
  expect(both('finished')).toEqual(['Finished', 'Finished']);
});

test('counts the messages that wait', () => {
  expect(line('finished', { queued: 1 })).toBe('Finished. 1 message waits');
  expect(line('working', { queued: 2 })).toBe('Working. 2 messages wait');
});

const repo = (more: Partial<SessionRow>): string | undefined =>
  describeSession(madeRow('one', more), 'finished', noon).repo;

test('names the repo by its last part, from the state if that has one', () => {
  expect(repo({})).toBeUndefined();
  expect(repo({ repo: { remote: 'example.invalid/team/lantern' } })).toBe('lantern');
  expect(repo({ repo: { box: 'a-box', folder: '/srv/boats/' } })).toBe('boats');
  const state = madeState({ repo: { remote: 'example.invalid/team/new' } });
  expect(repo({ state, repo: { remote: 'example.invalid/team/old' } })).toBe('new');
});

const words = (more: Partial<SessionRow>): string =>
  describeSession(madeRow('one', more), 'needs_you', noon, true).line;

test('one in a team that waits for its manager does not say that it waits for you', () => {
  expect(words(needs('question'))).toBe('Has a question for its manager');
  expect(words({ ...needs('question'), asks: 'Both?' })).toBe('Both?');
  expect(words(needs('held'))).toBe('Messages wait for its manager');
  expect(words(needs('failed'))).toBe('Its last turn failed');
  expect(words(needs(null))).toBe('Needs its manager');
});
