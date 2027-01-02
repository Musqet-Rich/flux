import { expect, onTestFinished, test, vi } from 'vitest';

import { badRelay } from '../../test/bad-relay.ts';
import { person } from '../../test/people.ts';
import { tempFolder } from '../../test/temp-folder.ts';
import { openBox } from '../open-box.ts';
import { boxRoom } from './box-room.ts';
import { boxesAwake } from './boxes-awake.ts';

test('once this box is at the relay again it calls the others soon, however long the pause was', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
  const box = await openBox(await tempFolder());
  const other = await person();
  await box.members.add({ key: other.key, type: 'full', name: undefined });
  const { url, callers } = await badRelay();
  const room = boxRoom({
    self: box.id,
    own: box.pair,
    members: box.members,
    store: box.log.store,
    others: boxesAwake(),
    now: () => 1000,
    relays: () => [url.origin],
    warn: () => {},
    serve: () => ({ frame: () => {}, gone: () => {} }),
  });
  const close = room.open();
  onTestFinished(() => {
    close();
    box.close();
    vi.useRealTimers();
  });
  const hosting = await callers.next();
  const pauses = vi.spyOn(globalThis, 'setTimeout');
  const last = (): number | undefined => pauses.mock.lastCall?.[1];
  // Not so long that the relay counts as away.
  for (const longest of [3000, 3500, 5500]) {
    vi.advanceTimersByTime(longest);
    // oxlint-disable-next-line eslint/no-await-in-loop
    const call = await callers.next();
    const count = pauses.mock.calls.length;
    call.socket.terminate();
    // oxlint-disable-next-line eslint/no-await-in-loop
    await vi.waitFor(() => {
      expect(pauses.mock.calls.length).toBeGreaterThan(count);
    });
  }
  expect(last()).toBeGreaterThanOrEqual(4000);
  await hosting.letIn();
  await vi.waitFor(() => {
    expect(last()).toBeLessThanOrEqual(3000);
  });
});
