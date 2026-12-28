import { expect, test } from 'vitest';

import type { FakeSocket } from '../test/fake-socket.ts';
import { fakeSocket } from '../test/fake-socket.ts';
import { Outbox } from './outbox.ts';

const piece = 65_536;

interface Watched extends FakeSocket {
  outbox: Outbox;
  // The names of what has gone, and `left` each time that something left which had to wait.
  gone: string[];
  // The names of what has started.
  started: string[];
  // Sends some bytes under a name.
  send: (name: string, bytes: number, from?: object) => void;
}

const watched = (): Watched => {
  const gone: string[] = [];
  const started: string[] = [];
  const fake = fakeSocket();
  const outbox = new Outbox(fake.socket, () => {
    gone.push('left');
  });
  const send = (name: string, bytes: number, from?: object): void => {
    outbox.send(new Uint8Array(bytes), {
      ...(from !== undefined && { from }),
      started: () => {
        started.push(name);
      },
      gone: () => {
        gone.push(name);
      },
    });
  };
  return Object.assign(fake, { outbox, gone, started, send });
};

test('a long message goes in pieces, one at a time, and is gone after the last', () => {
  const { outbox, got, gone, send, leave } = watched();
  send('long', 2 * piece + 1);
  expect(got).toEqual([{ data: piece, binary: true, fin: false }]);
  expect(outbox.isHolding).toBe(true);
  leave();
  leave();
  expect(got.slice(1)).toEqual([
    { data: piece, binary: true, fin: false },
    { data: 1, binary: true, fin: true },
  ]);
  expect(outbox.isHolding).toBe(false);
  expect(outbox.isWaiting).toBe(true);
  expect(gone).toEqual([]);
  leave();
  expect(gone).toEqual(['long']);
  expect(outbox.isWaiting).toBe(false);
});

test('text goes as text, in its turn', () => {
  const { outbox, got, send, leave } = watched();
  send('frame', piece);
  outbox.send('{}');
  expect(got).toHaveLength(1);
  leave();
  expect(got[1]).toEqual({ data: '{}', binary: false, fin: true });
});

test('several small ones go together, but not thousands', () => {
  const { got, gone, send, held, leave } = watched();
  for (let sent = 0; sent < 200; sent += 1) send(String(sent), 1);
  expect(held()).toBe(64);
  for (let left = 0; left < 200; left += 1) leave();
  expect(got).toHaveLength(200);
  expect(gone).toEqual(Array.from({ length: 200 }, (_, index) => String(index)));
  // The list is empty now, and works again.
  send('last', 1);
  expect(held()).toBe(1);
});

test('only what had to wait for the other side is a sign that it reads', () => {
  const fake = watched();
  fake.send('at once', 1);
  fake.leave();
  fake.isFull = true;
  fake.send('later', 1);
  fake.isFull = false;
  fake.leave();
  fake.isFull = true;
  fake.send('never', 1);
  fake.leave(new TypeError('closed'));
  expect(fake.gone).toEqual(['at once', 'left', 'later', 'never']);
});

test('closing forgets everything once, and nothing is sent after it', () => {
  const { outbox, got, gone, send, leave } = watched();
  send('a', 1);
  send('b', piece);
  send('c', piece);
  outbox.close();
  outbox.close();
  expect(gone).toEqual(['a', 'b', 'c']);
  leave();
  leave(new TypeError('closed'));
  send('d', 1);
  expect(gone).toEqual(['a', 'b', 'c', 'd']);
  expect(got).toHaveLength(1);
  expect(outbox.isWaiting).toBe(false);
});

test('an error closes it', () => {
  const { got, gone, send, leave } = watched();
  send('a', piece);
  send('b', piece);
  leave(new TypeError('closed'));
  expect(gone).toEqual(['a', 'b']);
  expect(got).toHaveLength(1);
});

test('one sender can be forgotten, except what has partly left', () => {
  const { outbox, got, gone, send, leave } = watched();
  const [one, two] = [{}, {}];
  send('partly', piece + 1, one);
  send('one', 1, one);
  send('two', 2, two);
  send('last', 1, one);
  outbox.forget(one);
  expect(gone).toEqual(['one', 'last']);
  // What is sent now comes after what was kept.
  send('new', 3, one);
  leave();
  expect(got.slice(1)).toEqual([
    { data: 1, binary: true, fin: true },
    { data: 2, binary: true, fin: true },
    { data: 3, binary: true, fin: true },
  ]);
});

test('the first in the list can be forgotten too, and the only one', () => {
  const { outbox, got, gone, send, leave } = watched();
  const from = {};
  send('sent', piece);
  send('first', 1, from);
  outbox.forget(from);
  send('second', 2);
  leave();
  expect(gone).toEqual(['first', 'sent']);
  expect(got).toHaveLength(2);
});

test('each message starts once, when its first piece goes', () => {
  const { started, send, leave } = watched();
  send('long', piece + 1);
  send('next', piece);
  expect(started).toEqual(['long']);
  leave();
  expect(started).toEqual(['long']);
  leave();
  expect(started).toEqual(['long', 'next']);
});

test('it may be closed by whoever hears that a message starts', () => {
  const { outbox, got, gone, send } = watched();
  outbox.send(new Uint8Array(piece + 1), {
    started: () => {
      outbox.close();
    },
    gone: () => {
      gone.push('closed');
    },
  });
  send('late', 1);
  expect(got).toHaveLength(1);
  expect(gone).toEqual(['closed', 'late']);
});
