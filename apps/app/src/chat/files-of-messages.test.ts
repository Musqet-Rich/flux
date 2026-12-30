import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { result } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { idOf, noon } from '../../test/made-row.ts';
import { Connection } from '../connection/connection.ts';
import { fileParts } from '../files/file-parts.ts';
import { chatActions } from './chat-actions.ts';
import type { Deliveries } from './deliveries.ts';
import { drafts } from './drafts.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: noon });
});
afterEach(() => {
  vi.useRealTimers();
});

const session = idOf('one');

// A file of two parts is beside what is written.
const start = async () => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  const sending = vi.fn<Deliveries['sending']>();
  const withdrawing = vi.fn<Deliveries['withdrawing']>();
  const { attached } = fileParts(connection);
  const actions = chatActions(connection, drafts(), { sending, withdrawing }, attached);
  seam.line.hello();
  attached.add(session, [new File([new Uint8Array(200_000)], 'a.bin')]);
  await vi.advanceTimersByTimeAsync(0);
  const file = String(attached.of(session).now()[0]?.id);
  return { seam, connection, attached, actions, file };
};

// Its message went, and the box has not answered to its first part.
const onItsWay = async () => {
  const one = await start();
  const { seam, connection, actions } = one;
  actions.send(session, 'Look', 'queue');
  await vi.advanceTimersByTimeAsync(0);
  // How many parts go after this is the result of the last command.
  const partsAfter = async (how: object): Promise<number> => {
    const id = connection.commands.now().at(-1)?.id;
    seam.line.entries(result(1, { id, ...how }));
    seam.line.answer(seam.line.last('attachment.put'), { has: 180_000 });
    await vi.advanceTimersByTimeAsync(0);
    return seam.line.asked('attachment.put').length - 1;
  };
  return { ...one, partsAfter };
};

test('an answer that the agent offers goes without the files beside what is written', async () => {
  const { seam, attached, actions } = await start();
  actions.answer(session, 'Yes', 'steer');
  const { params } = seam.line.last('command.send');
  expect(params).toMatchObject({ name: 'session.send', args: { message: { text: 'Yes' } } });
  expect(JSON.stringify(params)).not.toContain('a.bin');
  await vi.advanceTimersByTimeAsync(0);
  expect(attached.of(session).now()).toMatchObject([{ name: 'a.bin', state: 'ready' }]);
  expect(seam.line.asked('attachment.put')).toEqual([]);
});

test('the files of a message that was removed go no further, unless it was too late', async () => {
  const gone = await onItsWay();
  gone.actions.remove(session, 'm1', [gone.file]);
  await expect(gone.partsAfter({ state: 'done' })).resolves.toBe(0);
  const kept = await onItsWay();
  kept.actions.remove(session, 'm1', [kept.file]);
  await expect(kept.partsAfter({ state: 'refused', code: 'not_possible' })).resolves.toBe(1);
});

test('the same holds of one that was withdrawn', async () => {
  const gone = await onItsWay();
  gone.actions.withdraw(session, 'm1', [gone.file]);
  await expect(gone.partsAfter({ state: 'done', answer: { inTime: true } })).resolves.toBe(0);
  const late = await onItsWay();
  late.actions.withdraw(session, 'm1', [late.file]);
  await expect(late.partsAfter({ state: 'done', answer: { inTime: false } })).resolves.toBe(1);
});
