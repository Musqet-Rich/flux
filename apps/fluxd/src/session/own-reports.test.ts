import { expect, test } from 'vitest';

import { managedIn, obeys } from '../../test/managed-in.ts';
import { payingBox } from '../../test/paying-box.ts';
import { runningBox } from '../../test/running-box.ts';
import { signIns } from '../../test/sign-ins.ts';
import type { Step } from '../agent/script.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';

// What Flux itself reports of a Builder in a real box (6-director, 2 and 3.3).

const minute = 60_000;
const noService: Step = {
  do: 'end-turn',
  as: { how: 'out', why: 'service', reason: 'Out of reach.' },
};
const limit: Step = { do: 'end-turn', as: { how: 'out', why: 'limit', reason: 'No more.' } };

test('three that failed in a row, and each that somebody sends after that', async () => {
  const box = await runningBox(scriptedAgent(obeys));
  const builder = managedIn(box);
  await builder.orderAll('fail', 'fail', 'fail', 'fail');
  const again = 'failed_again operator';
  expect(builder.told()).toEqual(['failed manager', 'failed manager', again, again]);
  // The words of an error can hold a key.
  expect(JSON.stringify(builder.reports())).not.toContain('1234');
  await builder.orderAll('do it', 'fail');
  expect(builder.told().slice(4)).toEqual(['no_report none', 'failed manager']);
  const [first] = builder.reports();
  expect(first?.turn).toBe(box.bodies('turn.ended', builder.session)[0]?.turn);
});

test('what was stopped, by whom, and what is held since', async () => {
  const box = await runningBox(scriptedAgent(obeys));
  const { session, order, begin, stops, reports } = managedIn(box);
  await begin('wait');
  order('this as well');
  stops.lead();
  await box.turns(session, 1);
  expect(reports()).toMatchObject([{ code: 'stopped', kind: 'stopped', needs: 'none' }]);
  expect(reports()[0]?.status).toContain('Stopped by its manager.');
  expect(reports()[0]?.status).toContain('- From a manager: this as well');
});

test.each([
  ['the operator first', ['operator', 'lead']],
  ['its manager first', ['lead', 'operator']],
] as const)('both stop the same turn, %s: it is the operator who did', async (_, order) => {
  const stopped = Promise.withResolvers<'stopped'>();
  const box = await runningBox(scriptedAgent(obeys, { stop: () => stopped.promise }));
  const { session, begin, stops, reports } = managedIn(box);
  await begin('wait');
  expect(order.map((who) => stops[who]())).toEqual(['started', 'refused']);
  stopped.resolve('stopped');
  await box.turns(session, 1);
  expect(reports()).toMatchObject([
    { code: 'stopped', status: 'Stopped by the operator.', next: 'Leave it unless they ask.' },
  ]);
});

test('an account that is used up is not told, and the service once, and once more when it lasts', async () => {
  const { box, pass } = await payingBox(signIns.subscription, () => [noService]);
  const { session, order, told, reports } = managedIn(box);
  const again = async (time: number, count: number): Promise<void> => {
    pass(time);
    box.sessions.retry();
    await box.turns(session, count);
  };
  order('go');
  await box.turns(session, 1);
  expect(told()).toEqual(['service none']);
  await again(5 * minute, 2);
  await again(5 * minute, 3);
  expect(told()).toEqual(['service none']);
  await again(115 * minute, 4);
  expect(told()).toEqual(['service none', 'service manager']);
  expect(reports()[1]?.next).toContain('It tries again by itself');
  await again(5 * minute, 5);
  expect(told()).toHaveLength(2);
  const other = await payingBox(signIns.subscription, () => [limit]);
  const second = managedIn(other.box);
  await second.orderAll('go');
  expect(other.box.state(second.session)?.run).toBe('waiting_for_account');
  expect(second.told()).toEqual([]);
});
