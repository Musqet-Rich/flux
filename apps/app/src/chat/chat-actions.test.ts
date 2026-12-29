import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { result } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { idOf, noon } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import { watched } from '../connection/watched.ts';
import type { ChatActions } from './chat-actions.ts';
import { chatActions } from './chat-actions.ts';
import { deliveries } from './deliveries.ts';
import type { Drafts } from './drafts.ts';
import { drafts } from './drafts.ts';
import { openChat } from './open-chat.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const session = idOf('one');

const start = (): {
  seam: HandSeam;
  connection: Connection;
  written: Drafts;
  actions: ChatActions;
} => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  const written = drafts();
  const nowhere = watched({ session: undefined, isChat: false });
  const sent = deliveries(connection, openChat(connection, nowhere));
  return { seam, connection, written, actions: chatActions(connection, written, sent) };
};

test('each button asks its session for one thing', () => {
  const { seam, actions } = start();
  seam.line.hello();
  expect(actions.send(session, '\n  Hello\n \n', 'queue')).toBe(true);
  actions.stop(session, 't1');
  actions.sendNow(session, 'm1');
  actions.remove(session, 'm2');
  actions.withdraw(session, 'm3');
  const asked = seam.line.asked('command.send').map(({ params }) => params);
  expect(asked).toMatchObject([
    { to: session, name: 'session.send', args: { message: { text: '  Hello' }, mode: 'queue' } },
    { to: session, name: 'session.stop', args: { turn: 't1' } },
    { to: session, name: 'queue.now', args: { message: 'm1' } },
    { to: session, name: 'queue.remove', args: { message: 'm2' } },
    { to: session, name: 'cancel', args: { command: 'm3' } },
  ]);
});

test('nothing but spaces is not a message', () => {
  const { connection, actions } = start();
  expect(actions.send(session, ' \n ', 'steer')).toBe(false);
  expect(connection.commands.now()).toEqual([]);
});

test('a message that was not sent goes back in the box, below what is there', () => {
  const { seam, connection, written, actions } = start();
  seam.line.hello();
  const failAndWriteAgain = (text: string): void => {
    actions.send(session, text, 'steer');
    seam.line.refuse(seam.line.last('command.send'), 'not_allowed');
    for (const { id } of connection.commands.now()) actions.writeAgain(session, { id, text });
  };
  failAndWriteAgain('First');
  expect(written.of(session).now()).toBe('First');
  failAndWriteAgain('Second');
  expect(written.of(session).now()).toBe('First\nSecond');
  expect(connection.commands.now()).toEqual([]);
});

test('a draft is kept for each session, and through a break of the line', () => {
  const { seam, written } = start();
  seam.line.hello();
  written.of(session).set('half a thou');
  written.of(idOf('two')).set('other');
  seam.line.events.closed();
  expect(written.of(session).now()).toBe('half a thou');
  expect(written.of(idOf('three')).now()).toBe('');
});

test('a new choice takes away what became of the last one of that session, and nothing else', () => {
  const { seam, connection, actions } = start();
  seam.line.hello();
  actions.choose(session, { model: 'middle' });
  actions.choose(idOf('two'), { model: 'middle' });
  actions.send(session, 'Hello', 'steer');
  const [first, ...others] = connection.commands.now().map(({ id }) => id);
  for (const [at, id] of [first, ...others].entries()) {
    seam.line.entries(result(50 + at, { id, state: 'refused', code: 'unsupported' }));
  }
  actions.choose(session, { model: 'small' });
  const left = connection.commands.now().map(({ id }) => id);
  expect(left).toHaveLength(3);
  expect(left.slice(0, 2)).toEqual(others);
});
