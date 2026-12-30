import { attachmentLimits, folderFiles } from '@flux/protocol';
import { clocks, pretendFluxd } from '@flux/pretend-fluxd';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { HandKeep } from '../../test/hand-keep.ts';
import { newSession } from '../../test/made-up.ts';
import { Connection } from '../connection/connection.ts';
import { Downloads } from './downloads.ts';
import { fileParts } from './file-parts.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_800_000_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

test('a file goes to the box through breaks of the line, and comes back the same', async () => {
  const box = pretendFluxd({ clock: clocks.real, pace: 400, delay: 5, partSize: 3000 });
  const connection = new Connection(box, { version: '3.0.0' });
  await vi.advanceTimersByTimeAsync(20);
  const open = newSession(connection);
  await vi.advanceTimersByTimeAsync(50);
  const session = open();
  const { attached, uploads, readFile } = fileParts(connection);
  const content = Uint8Array.from({ length: attachmentLimits.part * 4 }, (_, at) => at % 253);
  attached.add(session, [new File([content], 'a.bin')]);
  await vi.advanceTimersByTimeAsync(0);
  const attachments = attached.send(session);
  const message = { text: 'Look', attachments };
  connection.command('session.send', session, { message, mode: 'queue' });
  const breakOff = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(7);
    box.cut();
    connection.tryNow();
    await vi.advanceTimersByTimeAsync(9);
  };
  await breakOff();
  await breakOff();
  await breakOff();
  await vi.advanceTimersByTimeAsync(20_000);
  const id = String(attachments[0]?.id);
  expect(uploads.now().get(id)).toMatchObject({ state: 'done', has: content.length });
  // As another page reads it.
  const read = fileParts(connection).readFile(id, session);
  await vi.advanceTimersByTimeAsync(5000);
  expect(new Uint8Array(await (await read).arrayBuffer())).toEqual(content);
  await expect(readFile(id, session)).resolves.toBe(attached.own(id));
});

test('a file in the shared folder comes to the device through breaks of the line', async () => {
  const box = pretendFluxd({ clock: clocks.real, pace: 400, delay: 5 });
  const connection = new Connection(box, { version: '3.0.0' });
  await vi.advanceTimersByTimeAsync(20);
  const { hold, keep, saved } = new HandKeep();
  const { downloads } = fileParts(connection, { hold, keep });
  const [home] = connection.boxes.now().boxes;
  const file = { box: String(home?.box), path: 'long.log' };
  downloads.start({ ...file, name: 'long.log' });
  const now = () => downloads.now().get(Downloads.keyOf(file));
  await vi.advanceTimersByTimeAsync(7);
  box.cut();
  await vi.advanceTimersByTimeAsync(100);
  expect(now()?.state).toBe('going');
  connection.tryNow();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(now()?.state).toBe('done');
  expect(saved.map(({ blob }) => blob.size)).toEqual([now()?.size]);
  expect(now()?.size).toBeGreaterThan(folderFiles.limits.part);
});
