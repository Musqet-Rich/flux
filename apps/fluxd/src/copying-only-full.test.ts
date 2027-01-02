import { expect, onTestFinished, test } from 'vitest';

import { checkApp } from '../test/check-app.ts';
import { person } from '../test/people.ts';
import { callBox } from '../test/real-relay.ts';
import { type WholeBox, wholeBox } from '../test/whole-box.ts';
import { logs } from './log/test/logs.ts';
import { openBox } from './open-box.ts';

// Who may copy the log of a box, through everything that is between it and whoever asks.

const entries = (by: ReturnType<typeof logs.writer>, value: number): object => ({
  type: 'live',
  topic: 'entries',
  data: { entries: [by.text('setting', { name: 'compact-at', value })] },
});

// The logs that it holds, once it has ended.
const logsIn = async ({ folder }: WholeBox): Promise<string[]> => {
  const box = await openBox(folder);
  onTestFinished(box.close);
  return Object.keys(box.log.store.held());
};

test('an app is refused the log, and what it sends as entries is nothing', async () => {
  const world = await wholeBox();
  const running = await world.start();
  const app = await checkApp(world);
  app.send(entries(logs.writer('other'), 100_001));
  expect(await app.refusal('log.have', { logs: {} })).toMatchObject({ code: 'unsupported' });
  const page = { log: logs.writer('other').log, after: 0 };
  expect(await app.refusal('log.page', page)).toMatchObject({ code: 'unsupported' });
  await running.close();
  expect(await logsIn(world)).not.toContain(logs.writer('other').log);
});

test('a limited box does not even get a hello', async () => {
  const world = await wholeBox();
  const limited = await person();
  const box = await openBox(world.folder);
  await box.members.add({ key: limited.key, type: 'limited' });
  box.close();
  await world.start();
  const caller = await callBox(world.relay, limited, world.box);
  void caller.call().catch(() => {});
  await caller.closed;
  expect(caller.got.size()).toBe(0);
});

test('a full box gives and gets the log, and the app hears of what it gave', async () => {
  const world = await wholeBox();
  const full = await person();
  const box = await openBox(world.folder);
  await box.members.add({ key: full.key, type: 'full' });
  box.close();
  await world.start();
  const other = await checkApp({ ...world, app: full, features: ['boxes'] });
  const app = await checkApp(world);
  // All that it holds is what it wrote of itself.
  const [[log, last]] = (await other.ask('log.have', { logs: {} })).flatMap(({ logs: held }) =>
    Object.entries(held),
  ) as [[string, number]];
  const pages = await other.ask('log.page', { log, after: 0 });
  expect(pages.flatMap((page) => page.entries)).toHaveLength(last);
  other.send(entries(logs.writer(full.id), 100_007));
  const got = await app.wait('the entry', () => app.bodies('setting')[0]);
  expect(got).toMatchObject({ value: 100_007 });
});
