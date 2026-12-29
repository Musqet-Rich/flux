import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { made, result } from '../../test/hand-line.ts';
import { idOf, noon } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import { watched } from '../connection/watched.ts';
import type { Place } from '../page/place-address.ts';
import type { DeliveriesView } from './deliveries.ts';
import { deliveries } from './deliveries.ts';
import { openChat } from './open-chat.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const session = idOf('one');

interface Started {
  seam: HandSeam;
  now: () => DeliveriesView;
  sentIds: () => string[];
  send: (name?: string) => string;
  withdraw: (message: string) => string;
  // The box tells what became of a command.
  tell: (id: string, state: string, more?: object) => void;
  read: (id: string) => string;
  go: (name: string) => void;
}

const start = (): Started => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  const place = watched<Place>({ session, isChat: true });
  const all = deliveries(connection, openChat(connection, place));
  seam.line.hello();
  return {
    seam,
    now: all.now,
    sentIds: () => all.now().sent.map(({ id }) => id),
    send: (name = 'one') => {
      const args = { message: { text: 'Yes' }, mode: 'steer' } as const;
      const sent = connection.command('session.send', idOf(name), args);
      all.sending(sent);
      return sent.id;
    },
    withdraw: (message) => {
      const sent = connection.command('cancel', session, { command: message });
      all.withdrawing(message, sent);
      return sent.id;
    },
    tell: (id, state, more = {}) => {
      seam.line.entries(result(20, { id, state, code: null, ...more }));
    },
    read: (id) =>
      made({ seq: 10, kind: 'msg.user', body: { id, from: 'operator', turn: 't2', text: 'Yes' } }),
    go: (name) => {
      place.set({ session: idOf(name), isChat: true });
    },
  };
};

test('a message that is done before its chat is there is kept until the chat has it', () => {
  const { seam, sentIds, send, tell, read, now } = start();
  const id = send();
  tell(id, 'done');
  expect(sentIds()).toEqual([id]);
  seam.line.page([read(id)], 20);
  expect(sentIds()).toEqual([]);
  expect(now().arrived).toEqual(new Set([id]));
});

test('after a break it is kept too, also if the page is refused', () => {
  const { seam, sentIds, send, tell } = start();
  seam.line.page([], 5);
  const id = send();
  seam.line.events.closed();
  vi.advanceTimersByTime(1000);
  seam.line.hello();
  tell(id, 'done');
  expect(sentIds()).toEqual([id]);
  seam.line.refuse(seam.line.last('session.page'), 'failed');
  expect(sentIds()).toEqual([id]);
  // Once all is there and it is not, it was taken out of the queue again.
  vi.advanceTimersByTime(30_000);
  seam.line.page([], 30);
  expect(sentIds()).toEqual([]);
});

test('one that is done while another session is open waits for its own chat', () => {
  const { seam, now, sentIds, send, tell, go, read } = start();
  seam.line.page([], 5);
  const id = send();
  go('two');
  seam.line.page([], 5);
  tell(id, 'done');
  expect(sentIds()).toEqual([id]);
  // A message arrives in the other chat.
  const there = send('two');
  seam.line.entries(
    made({
      seq: 11,
      kind: 'msg.user',
      session: idOf('two'),
      body: { id: there, from: 'operator', turn: 't2', text: 'Yes' },
    }),
  );
  expect(now().arrived).toEqual(new Set([there]));
  expect(sentIds()).toEqual([id]);
  go('one');
  expect(sentIds()).toEqual([id]);
  seam.line.page([read(id)], 20);
  expect(sentIds()).toEqual([]);
});

test('with the chat there nothing is kept, and what has arrived stays so after it is left', () => {
  const { seam, now, sentIds, send, tell, read, go } = start();
  seam.line.page([], 5);
  const [first, second] = [send(), send()];
  tell(first, 'done');
  expect(sentIds()).toEqual([]);
  seam.line.entries(read(second));
  go('two');
  tell(second, 'failed', { code: 'interrupted' });
  expect(now().arrived.has(second)).toBe(true);
});

test('knows which message was withdrawn too late', () => {
  const { now, send, withdraw, tell } = start();
  const [first, second, third] = [send(), send(), send()];
  tell(withdraw(first), 'done', { answer: { inTime: true } });
  tell(withdraw(second), 'done', { answer: { inTime: false } });
  // From a box that says something else.
  tell(withdraw(third), 'done', { answer: 'late' });
  expect(now().late).toEqual(new Set([second]));
});
