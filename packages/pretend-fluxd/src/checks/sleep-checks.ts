import type { BoxPresence } from '@flux/protocol';
import { commands } from '@flux/protocol';

import type { Bench, Sleeper } from './bench.ts';
import type { CheckApp } from './check-app.ts';
import { must } from './must.ts';
import type { SharedCheck } from './shared-check.ts';
import { sharedCheck } from './shared-check.ts';

const section = '2-messages-versions, 3.2';
const needs = 'sleeper';

const sleeperOf = ({ sleeper }: Bench): Sleeper => {
  must(sleeper !== undefined, 'the bench has a box that can sleep');
  return sleeper;
};

const heard = async (app: CheckApp, box: string, awake: boolean): Promise<BoxPresence> =>
  app.wait(`that a box ${awake ? 'woke' : 'went away'}`, () => {
    const last = app.live('boxes').findLast((one) => one.box === box);
    return last?.awake === awake ? last : undefined;
  });

// Wakes it, sends it to sleep, and waits until the app knows.
const asleep = async (app: CheckApp, { box, sleep, wake }: Sleeper): Promise<void> => {
  await wake();
  await sleep();
  await heard(app, box, false);
};

const isAwake = async (app: CheckApp, wanted: string): Promise<boolean | undefined> => {
  const parts = await app.ask('values.list', {});
  return parts.flatMap(({ boxes }) => boxes).find(({ box }) => box === wanted)?.awake;
};

const orderFor = ({ agent }: Bench, title: string): object => ({
  agent,
  title,
  message: { text: 'Hello' },
});

const pause = async (milliseconds: number): Promise<void> => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setTimeout(resolve, milliseconds, undefined);
  await promise;
};

export const sleepChecks: readonly SharedCheck[] = [
  sharedCheck(
    {
      section: '2-messages-versions, 2.3',
      name: 'a question for a box that sleeps is refused as away, and for no box as not found',
      needs,
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const sleeper = sleeperOf(bench);
      await asleep(app, sleeper);
      const params = { sort: 'text', id: crypto.randomUUID(), from: 0 };
      const { code } = await app.refusal('detail.get', params, sleeper.box);
      must(code === 'away', `the code is away, and not ${code}`);
      const nobody = `${'x'.repeat(22)}-${crypto.randomUUID()}`;
      const other = await app.refusal('detail.get', params, nobody);
      must(other.code === 'not_found', `the code is not_found, and not ${other.code}`);
    },
  ),

  sharedCheck(
    {
      section: '2-messages-versions, 2.4',
      name: 'an app hears when a box goes away and when it wakes',
      needs,
    },
    async ({ bench, connect }) => {
      const app = await connect();
      const sleeper = sleeperOf(bench);
      await asleep(app, sleeper);
      must((await isAwake(app, sleeper.box)) === false, 'the values say that it is away');
      await sleeper.wake();
      await heard(app, sleeper.box, true);
      must((await isAwake(app, sleeper.box)) === true, 'the values say that it is awake');
    },
  ),

  sharedCheck(
    { section, name: 'a command for a box that sleeps is taken, and done when it wakes', needs },
    async ({ bench, connect }) => {
      const app = await connect();
      const sleeper = sleeperOf(bench);
      await asleep(app, sleeper);
      const id = await app.command(sleeper.box, 'session.open', orderFor(bench, 'In the morning'));
      await app.rows();
      must(!app.bodies('command.result').some((one) => one.id === id), 'it waits');
      await sleeper.wake();
      const { state, answer } = await app.result(id);
      must(state === 'done', 'it is done after all');
      must(commands.isAnswer('session.open', answer), 'the answer names the session');
      must((await app.row(answer.session)).owner === sleeper.box, 'the box that slept owns it');
    },
  ),

  sharedCheck(
    { section, name: 'a cancel that comes before a box wakes is in time', needs },
    async ({ bench, connect }) => {
      const app = await connect();
      const sleeper = sleeperOf(bench);
      await asleep(app, sleeper);
      const { box, wake } = sleeper;
      const command = await app.command(box, 'session.open', orderFor(bench, 'Never mind'));
      const cancel = await app.command(box, 'cancel', { command });
      await wake();
      const { state, code } = await app.result(command);
      must(state === 'refused' && code === 'cancelled', 'the command is not done');
      const { answer } = await app.result(cancel);
      must(commands.isAnswer('cancel', answer) && answer.inTime, 'the cancel says it was in time');
    },
  ),

  sharedCheck(
    { section, name: 'a command that ran out while a box slept is not done', needs },
    async ({ bench, connect }) => {
      const app = await connect();
      const sleeper = sleeperOf(bench);
      await asleep(app, sleeper);
      const order = orderFor(bench, 'Too late');
      const until = { until: Date.now() + 50 };
      const id = await app.command(sleeper.box, 'session.open', order, until);
      await pause(100);
      await sleeper.wake();
      const { state, code } = await app.result(id);
      must(state === 'refused' && code === 'expired', 'it is refused as expired');
    },
  ),
];
