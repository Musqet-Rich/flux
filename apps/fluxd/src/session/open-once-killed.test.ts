// @full-writes
import { expect, test } from 'vitest';

import { byText } from '../../test/by-text.ts';
import { failingLog } from '../../test/failing-log.ts';
import { mortalBox } from '../../test/mortal-box.ts';
import { openedUnder, openingLead } from '../../test/opening-lead.ts';
import { readIn } from '../../test/read-in.ts';
import { scriptedAgent } from '../agent/scripted-agent.ts';
import type { Draft } from '../log/log-store.ts';

const script = byText({
  go: [{ do: 'call', tool: 'flux_open', input: { title: 'One', message: 'Do this.' } }],
});
const told = 'In that turn you had asked for these sessions already';

const has = (kind: string) => (drafts: readonly Draft[]) =>
  drafts.some((one) => one.kind === kind && !JSON.stringify(one.body).includes('app:'));
const isOrder = has('command');
const isOpening = (drafts: readonly Draft[]): boolean =>
  has('session.created')(drafts) && JSON.stringify(drafts).includes('"One"');

// What was opened by the time that the agent has carried on, and what it was told of it.
const afterDeath = async (
  isIt: (drafts: readonly Draft[]) => boolean,
  when: 'before' | 'after',
): Promise<{ opened: string[]; carryOn: string }> => {
  const lives = [failingLog.deadFrom(isIt, when)];
  const mortal = await mortalBox(scriptedAgent(script), (store) => lives.shift()?.(store) ?? store);
  const lead = openingLead(mortal.box(), 'go');
  await expect.poll(() => mortal.box().troubles.length).toBeGreaterThan(0);
  await mortal.killAndStart();
  const box = mortal.box();
  await box.turns(lead, 2);
  const [, carryOn = ''] = readIn(box, lead).map(([text]) => text);
  return { opened: openedUnder(box, lead), carryOn };
};

test('fluxd dies before the order is on the disk: nothing is opened', async () => {
  const { opened, carryOn } = await afterDeath(isOrder, 'before');
  expect(opened).toEqual([]);
  expect(carryOn).toContain('carry on');
  expect(carryOn).not.toContain(told);
});

// The next fluxd does what waits before it carries on, so the agent hears the id each time.
test.each([
  ['once the order is on the disk', isOrder, 'after'],
  ['just before it is done', isOpening, 'before'],
  ['once it is done', isOpening, 'after'],
] as const)('fluxd dies %s: one is opened, and the agent is told so', async (_, isIt, when) => {
  const { opened, carryOn } = await afterDeath(isIt, when);
  expect(opened).toEqual(['One']);
  expect(carryOn).toContain(`${told}, so do not open them a second time: "One" (open, its id is `);
});
