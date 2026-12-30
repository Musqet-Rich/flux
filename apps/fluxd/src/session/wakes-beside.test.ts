import { expect, test } from 'vitest';

import type { Draft } from '../log/log-store.ts';
import { byText } from '../../test/by-text.ts';
import { type GivingWorld, givingWorld, minute, second } from '../../test/giving-world.ts';
import { oneOfEach } from '../../test/one-of-each.ts';
import { signIns } from '../../test/sign-ins.ts';

// A wake that is due while something else is done with the session: nothing is lost, and nothing is given
// twice (6-director, 3.3).

const reads = (input: number) => ({ do: 'use', usage: { model: 'large', input } }) as const;

test('a context that is too large is compacted before it, once', async () => {
  let compacted = 0;
  const { box, lead, read, report, pass, wakes, woken } = await givingWorld({
    script: byText({ hello: [reads(900_000)] }),
    compact: () => {
      compacted += 1;
      return Promise.resolve(5000);
    },
  });
  box().store.append([{ kind: 'setting', body: { name: 'compact-at', value: 100_000 } }]);
  box().send(lead, 'hello');
  await box().turns(lead, 1);
  await box().until(() => box().state(lead)?.context === 900_000);
  report('one');
  pass(5 * second);
  await woken(1);
  expect(compacted).toBe(1);
  expect(read).toHaveLength(2);
  expect(wakes()).toHaveLength(1);
});

test('the context is cleared while it is due: it comes in the new one', async () => {
  const { box, lead, read, report, pass, wakes, woken } = await givingWorld();
  box().send(lead, 'hello');
  await box().turns(lead, 1);
  report('one');
  const clear = box().command('session.clear', {}, { to: lead });
  expect(box().result(clear)?.state).toBe('done');
  pass(5 * second);
  await woken(1);
  expect(read).toHaveLength(2);
  expect(read[1]).toMatch(/^\[From Flux\]\n\n[^]*You are a Lead\.[^]*says one/u);
  expect(wakes()).toHaveLength(1);
});

test('the context is cleared right after it: it is not given again', async () => {
  const { box, lead, report, pass, wakes, woken } = await givingWorld();
  report('one');
  pass(5 * second);
  await woken(1);
  box().command('session.clear', {}, { to: lead });
  pass(10 * minute);
  expect(wakes()).toHaveLength(1);
});

test('a sign-in that was found keeps it back until the operator has answered', async () => {
  const { box, lead, report, pass, wakes, woken } = await givingWorld({
    signIn: () => signIns.and(signIns.repoKey),
  });
  report('one');
  pass(5 * second);
  await box().until(() => box().state(lead)?.why === 'sign_in');
  pass(minute);
  expect(wakes()).toEqual([]);
  signIns.answer(box(), lead, 'use');
  pass(second);
  await woken(1);
  expect(wakes()).toMatchObject([{ reports: [{ id: 'one' }] }]);
});

test('a manager that is settled, or whose agent this box does not have, is not woken', async () => {
  const { box, settle, lead, report, pass, wakes } = await givingWorld();
  settle(lead);
  report('one');
  pass(10 * minute);
  expect(wakes()).toEqual([]);
  expect(box().troubles).toEqual([]);
});

// What waits, but for a wake, as none ever does.
const others = ({ lead }: GivingWorld, isWithOrders: boolean): Draft[] =>
  oneOfEach.drafts(lead, 'waiting').filter(({ body }) => {
    const text = JSON.stringify(body);
    return !text.includes('a-wake') && (isWithOrders || !text.includes('"from":"session:'));
  });

const atRest = async ({ box, lead }: GivingWorld): Promise<void> =>
  box().until(() => box().queue(lead).length === 0 && box().state(lead)?.doing === 'none');

test.each([
  // An order from above takes the reports along, so nothing is left for a wake.
  {
    withOrders: true,
    count: 0,
    order: ['carry-on', 'a-steer', 'of-the-operator', 'an-order', 'not-known'],
  },
  { withOrders: false, count: 1, order: ['carry-on', 'of-the-operator', 'not-known'] },
])(
  'one of each waits when it is due, orders: $withOrders',
  async ({ withOrders, order, count }) => {
    const world = await givingWorld();
    const { box, read, report, pass, wakes, woken, again } = world;
    report('one');
    box().store.append(others(world, withOrders));
    // The next fluxd finds all of it.
    await again();
    await atRest(world);
    expect(wakes()).toEqual([]);
    pass(2 * minute);
    await woken(count);
    expect(wakes()).toHaveLength(count);
    expect(oneOfEach.readIn(read.flatMap((text) => text.split('\n')))).toEqual(order);
    expect(read.filter((text) => text.includes('says one'))).toHaveLength(1);
    // With the order, or in a wake after all the others.
    expect(read.findIndex((text) => text.includes('says one'))).toBe(3);
  },
);
