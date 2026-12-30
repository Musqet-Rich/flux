import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HandSeam } from '../../test/hand-seam.ts';
import { idOf, noon } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import { watched } from '../connection/watched.ts';
import { fileParts } from '../files/file-parts.ts';
import { chatActions } from './chat-actions.ts';
import { deliveries } from './deliveries.ts';
import { drafts } from './drafts.ts';
import { openChat } from './open-chat.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const session = idOf('one');

const start = () => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  const written = drafts();
  const nowhere = watched({ session: undefined, isChat: false });
  const sent = deliveries(connection, openChat(connection, nowhere));
  const { attached } = fileParts(connection);
  const actions = chatActions(connection, written, sent, attached);
  return { seam, connection, written, attached, actions };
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
    for (const { id } of connection.commands.now())
      actions.writeAgain(session, { id, text, files: [] });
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

test('a message can be nothing but its files, and they go to the box along with it', async () => {
  const { seam, attached, actions } = start();
  seam.line.hello();
  attached.add(session, [new File(['abc'], 'a.txt')]);
  await vi.advanceTimersByTimeAsync(0);
  const id = attached.of(session).now()[0]?.id;
  expect(actions.send(session, ' ', 'steer')).toBe(true);
  expect(seam.line.last('command.send').params).toMatchObject({
    args: { message: { text: '', attachments: [{ id, name: 'a.txt', size: 3 }] } },
  });
  expect(attached.of(session).now()).toEqual([]);
  await vi.advanceTimersByTimeAsync(0);
  expect(seam.line.last('attachment.put').params).toEqual({ id, from: 0, data: 'YWJj', size: 3 });
});

test('the files of a message that was not sent come back with its words, or go no further', async () => {
  const { seam, connection, attached, actions } = start();
  const parts = (): number => seam.line.asked('attachment.put').length;
  seam.line.hello();
  attached.add(session, [new File([new Uint8Array(200_000)], 'a.bin')]);
  await vi.advanceTimersByTimeAsync(0);
  const file = { id: String(attached.of(session).now()[0]?.id), name: 'a.bin', size: 200_000 };
  actions.send(session, 'Look', 'steer');
  expect(attached.of(session).now()).toEqual([]);
  await vi.advanceTimersByTimeAsync(0);
  seam.line.refuse(seam.line.last('command.send'), 'not_allowed');
  const id = String(connection.commands.now()[0]?.id);
  actions.writeAgain(session, { id, text: 'Look', files: [file] });
  expect(attached.of(session).now()).toMatchObject([{ name: 'a.bin', state: 'ready' }]);
  actions.dismiss(id, [file.id]);
  seam.line.answer(seam.line.last('attachment.put'), { has: 180_000 });
  await vi.advanceTimersByTimeAsync(0);
  expect(parts()).toBe(1);
});
