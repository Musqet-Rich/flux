import { expect, test } from 'vitest';

import { answersWorld } from '../../test/answers-world.ts';
import { drafts } from '../../test/drafts.ts';
import type { HandApp } from '../../test/hand-app.ts';
import type { Live } from '../session/live.ts';

const { say } = drafts;

const write = (session: string, at: number, text: string, turn = 't'): Live => ({
  topic: 'stream',
  data: { session, turn, at, text },
});
const tool = (session: string, id: string, state: 'running' | 'done' | 'failed'): Live => ({
  topic: 'tool',
  data: { session, turn: 't', id, name: 'Bash', title: 'ls', state },
});
const open = (app: HandApp, session: string): void => {
  app.parts('session.page', { session, seen: {} });
};

test('text and tools go to an app that has the session open, as they come', async () => {
  const { answers, greeted, session } = await answersWorld();
  const [app, other, gone] = [greeted(), greeted(), greeted()];
  open(app, session);
  open(gone, session);
  gone.parts('session.leave', { session });
  const shown = [write(session, 0, 'He'), write(session, 2, 'llo'), tool(session, 'a', 'running')];
  for (const one of shown) answers.live(one);
  answers.live({ topic: 'entries', data: { entries: ['x'] } });
  const live = shown.map(({ topic, data }) => ({ type: 'live', topic, data }));
  expect(app.frames.filter(({ type }) => type === 'live')).toEqual(live);
  expect(other.live('stream')).toEqual([]);
  expect(gone.live('stream')).toEqual([]);
});

test('an app that opens a session in a turn first gets the page, then all that is under way', async () => {
  const { answers, greeted, session } = await answersWorld();
  const elsewhere = `${session}-more`;
  for (const one of [
    tool(session, 'a', 'running'),
    tool(session, 'b', 'running'),
    tool(session, 'c', 'running'),
    tool(session, 'a', 'done'),
    tool(session, 'c', 'failed'),
    write(session, 0, 'an older piece'),
    write(session, 0, 'He', 't2'),
    write(session, 2, 'llo', 't2'),
    write(elsewhere, 0, 'x'),
  ]) {
    answers.live(one);
  }
  const app = greeted();
  open(app, session);
  expect(app.frames.map(({ type }) => type)).toEqual(['hello', 'res', 'live', 'live']);
  expect(app.live('tool')).toMatchObject([{ id: 'b', state: 'running' }]);
  expect(app.live('stream')).toEqual([{ session, turn: 't2', at: 0, text: 'Hello' }]);
});

test('a finished piece is an entry, and is not under way any more', async () => {
  const { answers, append, greeted, session } = await answersWorld();
  const under = (): unknown[] => {
    const app = greeted();
    open(app, session);
    return app.live('stream');
  };
  answers.live(write(session, 0, 'Hello'));
  append({ kind: 'note', session, term: 1, body: { text: 'x' } });
  append(say(`${session}-more`, 'x'));
  expect(under()).toHaveLength(1);
  append(say(session, 'Hello'));
  expect(under()).toEqual([]);
  answers.live(write(session, 0, 'cut'));
  const ended = { turn: 't', how: 'cut', read: [] };
  append({ kind: 'turn.ended', session, term: 1, body: ended });
  expect(under()).toEqual([]);
});

test('a long piece comes in frames that fit', async () => {
  const { answers, greeted, session } = await answersWorld();
  const text = '\u0001'.repeat(150_000);
  answers.live(write(session, 0, text));
  const app = greeted();
  open(app, session);
  const pieces = app.live('stream');
  expect(pieces.map(({ at }) => at)).toEqual([0, 65_536, 131_072]);
  expect(pieces.map((one) => one.text).join('')).toBe(text);
});
