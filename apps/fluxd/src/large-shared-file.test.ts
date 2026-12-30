import { appendFileSync, rmSync } from 'node:fs';
import { expect, test } from 'vitest';

import { checkApp } from '../test/check-app.ts';
import { echoAgent } from '../test/echo-agent.ts';
import { largeFile as large } from '../test/large-file.ts';
import { type Held, measuredFluxd } from '../test/measured-fluxd.ts';
import { callBox } from '../test/real-relay.ts';
import { runs } from '../test/runs.ts';
import type { WholeBox } from '../test/whole-box.ts';
import { joined, wholeBox } from '../test/whole-box.ts';

const megabyte = 1_048_576;

// fluxd as a program of its own, so that only what it holds itself is measured.
const programAt = async ({ relay, app, box, home, folder }: WholeBox): Promise<Held> => {
  const caller = await callBox(relay, app, box);
  const fluxd = measuredFluxd(home, folder, relay.url.origin);
  await joined(caller);
  caller.close();
  return fluxd;
};

test('110 MB go through the relay in parts, and never are in the memory of fluxd as a whole', async () => {
  const whole = await wholeBox();
  large.put(whole.folder);
  const held = await programAt(whole);
  const app = await checkApp(whole);
  const { id } = whole.box;
  const before = await held();
  const first = await large.partAt(app, id, 0);
  const during: number[] = [];
  const end = await large.readOn((from) => large.partAt(app, id, from), first, {
    during: async () => {
      during.push(await held());
    },
  });
  expect(end.subarray(-3).toString()).toBe('end');
  expect(during.length).toBeGreaterThan(100);
  // Far less than the file.
  expect((Math.max(...during) - before) / megabyte).toBeLessThan(40);
}, 60_000);

test('a message is answered while a large file is read, and a new line goes on where it stopped', async () => {
  const whole = await wholeBox();
  await whole.start(runs(echoAgent));
  const file = large.put(whole.folder);
  const { id } = whole.box;
  const [app, chat] = [await checkApp(whole), await checkApp(whole)];
  const session = await chat.begin('Hello.');
  await chat.rest(session, 1);
  const first = await large.partAt(app, id, 0);
  let isRead = false;
  const reading = (async () => {
    const end = await large.readOn((from) => large.partAt(app, id, from), first, {
      after: large.size - 40 * megabyte,
    });
    isRead = true;
    return end;
  })();
  await chat.say(session, 'Are you there?');
  await chat.rest(session, 2);
  expect(isRead).toBe(false);
  expect(chat.bodies('msg.agent', session).map(({ text }) => text)).toContain('re: Are you there?');
  expect((await reading).subarray(-3).toString()).toBe('end');
  app.close();
  const again = await checkApp(whole);
  const next = await large.partAt(again, id, 180_000);
  expect(next).toMatchObject({ size: large.size, version: first.version });
  appendFileSync(file, 'more');
  const changed = await large.partAt(again, id, 360_000);
  expect(changed.version).not.toBe(first.version);
  rmSync(file);
  const { code } = await again.refusal('files.read', { box: id, path: large.path, from: 540_000 });
  expect(code).toBe('not_found');
  expect(whole.said).toEqual([]);
}, 60_000);
