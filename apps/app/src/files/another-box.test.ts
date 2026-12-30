import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { box } from '../../test/hand-line.ts';
import { HandSeam } from '../../test/hand-seam.ts';
import { Connection } from '../connection/connection.ts';
import { fileParts } from './file-parts.ts';
import { wayText } from './way-text.ts';

beforeEach(() => {
  vi.useFakeTimers({ now: 1_000_000 });
});
afterEach(() => {
  vi.useRealTimers();
});

const settle = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);

test('a file goes on only once the app is connected to its box again', async () => {
  const seam = new HandSeam();
  const connection = new Connection(seam, { version: '3.0.0' });
  const { attached, uploads } = fileParts(connection);
  const reachAnother = async (which: string): Promise<void> => {
    seam.line.events.closed();
    await vi.advanceTimersByTimeAsync(500);
    seam.line.reached = which;
    seam.line.hello();
    await settle();
  };
  seam.line.hello();
  attached.add('one', [new File([new Uint8Array(200_000)], 'a.bin')]);
  await settle();
  const [file] = attached.send('one', box);
  const id = String(file?.id);
  await settle();
  seam.line.answer(seam.line.last('attachment.put'), { has: 180_000 });
  await settle();
  expect(uploads.now().get(id)).toMatchObject({ state: 'going', has: 180_000 });

  await reachAnother('box-box-box-box-box-02');
  // It may hear of the part that was on its way. What it says of that does not count.
  for (const asked of seam.line.asked('attachment.put')) seam.line.answer(asked, { has: 0 });
  await vi.advanceTimersByTimeAsync(30_000);
  const upload = uploads.now().get(id);
  expect(upload).toMatchObject({ state: 'waits', code: 'elsewhere', has: 180_000 });
  expect(seam.line.asked('attachment.put').length).toBeLessThan(2);
  const text = wayText({ size: 200_000, upload, arrived: undefined, isUp: true });
  expect(text).toContain('connected to another box');

  await reachAnother(box);
  await vi.advanceTimersByTimeAsync(30_000);
  seam.line.answer(seam.line.last('attachment.put'), { has: 200_000 });
  await settle();
  expect(uploads.now().get(id)).toMatchObject({ state: 'done' });
});
