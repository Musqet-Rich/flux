import type { CommandResult } from '@flux/protocol';
import { expect, test } from 'vitest';

import { first, readAll, TestApp } from '../test/test-app.ts';
import { network } from './network.ts';

const director = `${network.harbour}-director`;
const asleep = `${network.attic}-asleep`;

const say = (app: TestApp, text: string, mode = 'steer', to = director): string =>
  app.command(to, 'session.send', { message: { text }, mode });

const results = (app: TestApp, id: string): CommandResult[] =>
  app.bodies('command.result').filter((one) => one.id === id);

const kinds = (app: TestApp): string[] => app.entries().map(({ kind }) => kind);

// The pieces of text as an app puts them together, and fails if one is missing.
const pieces = (app: TestApp): string[] => {
  const all: string[] = [];
  for (const { at, text } of app.live('stream')) {
    const before = at === 0 ? '' : (all.pop() ?? '');
    if (at !== before.length) throw new Error(`a gap before ${text}`);
    all.push(before + text);
  }
  return all;
};

test('a message starts a turn that streams, uses tools, and ends', () => {
  const app = new TestApp();
  app.ask('session.page', { session: director, seen: {} });
  const id = say(app, 'Ship it');
  expect(results(app, id)).toMatchObject([{ state: 'done' }]);
  expect(app.row(director)).toMatchObject({ state: { run: 'working', doing: 'turn' } });
  app.clock.pass(10_000);
  expect(app.bodies('msg.agent')).toHaveLength(2);
  // What was streamed is what was then written, with nothing missing.
  expect(pieces(app)).toEqual(app.bodies('msg.agent').map(({ text }) => text));
  expect(app.live('tool').map(({ state }) => state)).toEqual([
    'running',
    'done',
    'running',
    'done',
  ]);
  expect(kinds(app)).toEqual([
    'command',
    'queue',
    'command.result',
    'queue',
    'msg.user',
    'session.state',
    'msg.agent',
    'msg.agent',
    'turn.ended',
    'session.state',
  ]);
  expect(app.row(director)).toMatchObject({ queued: 0, state: { run: 'finished', doing: 'none' } });
});

test('only an app that opened the session gets its text as it is written', () => {
  const app = new TestApp();
  say(app, 'Ship it');
  app.clock.pass(10_000);
  expect(app.live('stream')).toEqual([]);
  expect(app.live('tool')).toEqual([]);
});

test('an app that has left a session gets no more of what is written there', () => {
  const app = new TestApp();
  app.ask('session.page', { session: director, seen: {} });
  say(app, 'Ship it');
  app.clock.pass(15);
  expect(app.live('stream')).toHaveLength(1);
  app.ask('session.leave', { session: director });
  app.ask('session.leave', { session: asleep });
  app.clock.pass(10_000);
  expect(app.live('stream')).toHaveLength(1);
  expect(app.live('tool')).toEqual([]);
});

test('an app that opens it in mid-turn is first sent the piece so far and the running tool', () => {
  const app = new TestApp();
  say(app, 'Ship it');
  app.clock.pass(25);
  app.ask('session.page', { session: director, seen: {} });
  expect(app.live('stream')).toMatchObject([{ at: 0, text: 'I will look at that now.' }]);
  // Only when it opens it, not for an older page.
  const { entries } = app.ask('session.page', { session: director, seen: {} });
  const last = first(readAll(entries).toReversed());
  const before = { log: last.log, seq: last.seq };
  const sent = app.live('stream').length;
  app.ask('session.page', { session: director, seen: {}, before });
  expect(app.live('stream')).toHaveLength(sent);

  const later = new TestApp();
  say(later, 'Ship it');
  later.clock.pass(45);
  later.ask('session.page', { session: director, seen: {} });
  expect(later.live('tool')).toMatchObject([{ state: 'running' }]);
});

test('sent twice it is done once, and the repeat brings the result again', () => {
  const app = new TestApp();
  const until = app.clock.now() + 1000;
  const args = { message: { text: 'Ship it' }, mode: 'queue' };
  const order = { id: 'same', to: director, name: 'session.send', args, until };
  app.parts('command.send', order);
  app.parts('command.send', order);
  const texts = app.live('entries').flatMap(({ entries }) => entries);
  expect(texts.filter((text) => text.includes('"kind":"command"'))).toHaveLength(1);
  expect(new Set(texts).size).toBe(texts.length - 1);
  expect(results(app, 'same')).toHaveLength(2);
});

test('opens a session, says which, and starts on its first message', () => {
  const app = new TestApp();
  const args = { agent: 'claude', title: 'New one', message: { text: 'Begin' }, model: 'large' };
  const id = app.command(network.workshop, 'session.open', args);
  const { answer } = first(results(app, id));
  const { session } = answer as { session: string };
  expect(app.row(session)).toMatchObject({
    title: 'New one',
    owner: network.workshop,
    state: { run: 'working', model: 'large' },
  });
});

test('changes the model of a session and leaves its effort', () => {
  const app = new TestApp();
  app.command(director, 'session.model', { effort: 'high' });
  app.command(director, 'session.model', { model: 'small' });
  expect(app.row(director)).toMatchObject({
    state: { model: 'small', effort: 'high', why: 'question' },
  });
});

test('a command for a box that sleeps is taken and waits', () => {
  const app = new TestApp();
  const id = say(app, 'Wake up', 'steer', asleep);
  app.clock.pass(10_000);
  expect(kinds(app)).toEqual(['command']);
  expect(results(app, id)).toEqual([]);
});

test('a cancel wins if it comes first, and says so', () => {
  const app = new TestApp();
  const until = app.clock.now() + 1000;
  const args = { message: { text: 'Oh no' }, mode: 'queue' };
  app.line.send({
    type: 'req',
    id: 'a',
    method: 'command.send',
    params: { id: 'cancel', to: director, name: 'cancel', args: { command: 'late' }, until },
  });
  app.parts('command.send', { id: 'late', to: director, name: 'session.send', args, until });
  expect(results(app, 'cancel')).toMatchObject([{ state: 'done', answer: { inTime: true } }]);
  expect(results(app, 'late')).toMatchObject([{ state: 'refused', code: 'cancelled' }]);

  const done = say(app, 'Too late');
  const cancel = app.command(director, 'cancel', { command: done });
  expect(results(app, cancel)).toMatchObject([{ answer: { inTime: false } }]);
  expect(results(app, done)).toHaveLength(1);
});

test('refuses what it lacks, what is too late, and what cannot be', () => {
  const app = new TestApp();
  const code = (name: string, args: unknown, more?: object, to = director): unknown =>
    first(results(app, app.command(to, name, args, more))).code;
  const args = { message: { text: 'Hello' }, mode: 'steer' };
  expect(code('session.send', args, { needs: ['glow'] })).toBe('unsupported');
  expect(code('session.sing', {})).toBe('unsupported');
  expect(code('session.send', { mode: 'loud' })).toBe('unsupported');
  expect(code('session.move', { box: network.workshop, now: true })).toBe('unsupported');
  expect(code('session.send', args, { until: app.clock.now() - 1 })).toBe('expired');
  expect(code('session.send', args, {}, network.harbour)).toBe('not_possible');
  const open = { agent: 'claude', title: 'x', message: { text: 'x' } };
  expect(code('session.open', open)).toBe('not_possible');
  expect(app.bodies('msg.user')).toEqual([]);
});
