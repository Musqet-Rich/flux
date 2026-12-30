// @full-writes
import { randomUUID } from 'node:crypto';
import { expect, test } from 'vitest';

import type { CheckApp } from '../../../packages/pretend-fluxd/src/checks/check-app.ts';
import { checkApp } from '../test/check-app.ts';
import type { Running } from '../test/fluxd-program.ts';
import { fluxdAtRelay } from '../test/fluxd-program.ts';
import { callBox } from '../test/real-relay.ts';
import type { WholeBox } from '../test/whole-box.ts';
import { joined, wholeBox } from '../test/whole-box.ts';

const secret = 'words that only the two of us know';

// The program itself, at the relay of the test.
const run = async ({ relay, home, folder, app, box }: WholeBox): Promise<Running> => {
  const caller = await callBox(relay, app, box);
  const running = fluxdAtRelay(home, folder, relay.url.origin);
  await joined(caller);
  caller.close();
  return running;
};

const answeredIn = (app: CheckApp): Set<string> =>
  new Set(app.frames.flatMap((one) => (one.type === 'res' ? [one.id] : [])));
const waitingIn = async (app: CheckApp, session: string): Promise<string[]> => {
  const { queue = [] } = await app.page(session);
  return queue.flatMap((one) => (one.kind === 'queue' ? [one.body.id] : []));
};

test('killed while it answers, it has done everything it said yes to, once', async () => {
  const whole = await wholeBox();
  const first = await run(whole);
  const app = await checkApp(whole);
  const session = await app.begin(secret);
  const orders = Array.from({ length: 100 }, (_, at) => ({
    id: randomUUID(),
    to: session,
    name: 'session.send',
    args: { message: { text: `${secret} ${String(at)}` }, mode: 'queue' },
    until: 4e12,
  }));
  for (const params of orders) {
    app.send({ type: 'req', id: params.id, method: 'command.send', params });
  }
  const accepted = (): string[] => {
    const answered = answeredIn(app);
    return orders.map(({ id }) => id).filter((id) => answered.has(id));
  };
  // One of the first, so the others are still under way.
  await app.wait('some answers', () => accepted()[5]);
  first.child.kill('SIGKILL');
  await first.ended;
  const yes = accepted();
  expect(yes.length).toBeLessThan(orders.length);

  const second = await run(whole);
  const later = await checkApp(whole);
  expect(await waitingIn(later, session)).toEqual(expect.arrayContaining(yes));
  // An app that got no answer sends it again, and one that did may do so too.
  for (const order of orders) {
    // One after the other, as each may have to wait long for a busy disk.
    // oxlint-disable-next-line eslint/no-await-in-loop
    await later.ask('command.send', order);
  }
  await Promise.all(orders.map(({ id }) => later.result(id)));
  const all = await waitingIn(later, session);
  expect(all).toHaveLength(orders.length + 1);
  expect(new Set(all).size).toBe(orders.length + 1);

  second.child.kill('SIGTERM');
  const { code, out, error } = await second.ended;
  expect({ code, error }).toEqual({ code: 0, error: '' });
  // Nothing of what was said gets into what the program prints.
  expect(`${out}${first.errors()}${second.errors()}`).not.toContain(secret);
}, 90_000);
