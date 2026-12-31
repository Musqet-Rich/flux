// @full-writes
import { expect, test } from 'vitest';

import { givenTo } from '../../test/order-world.ts';
import { orderingLead } from '../../test/ordering-lead.ts';
import { ordersAfterDeath } from '../../test/orders-after-death.ts';
import type { RunningBox } from '../../test/start-box.ts';
import { teamIn } from '../../test/team-world.ts';

const { web, api, order } = orderingLead;
const { isOf, come, later } = ordersAfterDeath;
const told = 'In that turn you had given these orders already, so do not give them a second time';
test('fluxd dies before the orders are on the disk: none was given', async () => {
  const { given, carryOn } = await come(isOf('command'), 'before');
  expect(given).toEqual([[], []]);
  expect(carryOn).toContain('carry on');
  expect(carryOn).not.toContain(told);
});

test.each([
  ['once the orders are on the disk', isOf('command'), 'after'],
  ['just before the first is done', isOf('queue'), 'before'],
  ['once the first is done', isOf('queue'), 'after'],
] as const)('fluxd dies %s: each is given once, and the Lead is told', async (_, isIt, when) => {
  const { given, carryOn } = await come(isIt, when);
  expect(given).toEqual([[order], [order]]);
  expect(carryOn).toContain(
    `${told}: "Do this" to "web" id ${web} (delivered), "Do this" to "api" id ${api} (delivered). A command`,
  );
});

const cameOf = ({ store, bodies }: RunningBox): (string | null | undefined)[] =>
  bodies('command')
    .filter(({ name, by }) => name === 'session.send' && by.startsWith('session:'))
    .flatMap(({ id }) => store.results(id).map(({ body }) => body.code));

const day = 24 * 60 * 60_000;

test('an order is good for 24 hours', async () => {
  const { box } = await later(1000 + day);
  expect(cameOf(box)).toEqual([null, null]);
});

test('one that comes too late stays in the log as refused', async () => {
  const { box, carryOn } = await later(1001 + day);
  expect(cameOf(box)).toEqual(['expired', 'expired']);
  expect(givenTo(box, web)).toEqual([]);
  expect(carryOn).not.toContain(told);
  expect(carryOn).toContain(
    `did not arrive, so give one again if it is still wanted: "Do this" to "web" id ${web}, "Do this" to "api" id ${api}. A command`,
  );
});

test('one whose session is gone by then stays in the log as refused, and the other is given', async () => {
  const { box, carryOn } = await later(2000, ({ store }) => {
    teamIn(store).erase(web);
  });
  expect(cameOf(box)).toEqual(['not_possible', null]);
  expect(givenTo(box, api)).toEqual([order]);
  expect(carryOn).toContain(
    `a second time: "Do this" to "api" id ${api} (delivered). These orders`,
  );
  expect(carryOn).toContain(`still wanted: "Do this" to "web" id ${web}. A command`);
});
