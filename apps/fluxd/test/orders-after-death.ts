import { expect } from 'vitest';

import type { Draft } from '../src/log/log-store.ts';
import { failingLog } from './failing-log.ts';
import { mortalBox } from './mortal-box.ts';
import { givenTo } from './order-world.ts';
import { orderingLead } from './ordering-lead.ts';
import { readIn } from './read-in.ts';
import { runningBox } from './running-box.ts';
import type { RunningBox } from './start-box.ts';

type IsIt = (drafts: readonly Draft[]) => boolean;

const { web, api, agent, lead: leadIn } = orderingLead;

// A write of this kind that has to do with the orders.
const isOf =
  (kind: string): IsIt =>
  (drafts) =>
    drafts.some((one) => one.kind === kind) && JSON.stringify(drafts).includes('Do this.');

const carryOnOf = async (box: RunningBox, lead: string): Promise<string> => {
  await box.turns(lead, 2);
  return readIn(box, lead)[1]?.[0] ?? '';
};

// What the two were given by the time that the Lead has carried on, and what that was told of it.
const come = async (
  isIt: IsIt,
  when: 'before' | 'after',
): Promise<{ given: string[][]; carryOn: string }> => {
  const lives = [failingLog.deadFrom(isIt, when)];
  const mortal = await mortalBox(agent(), (store) => lives.shift()?.(store) ?? store);
  const lead = leadIn(mortal.box());
  await expect.poll(() => mortal.box().troubles.length).toBeGreaterThan(0);
  await mortal.killAndStart();
  const box = mortal.box();
  const carryOn = await carryOnOf(box, lead);
  return { given: [web, api].map((one) => givenTo(box, one)), carryOn };
};

// A fluxd that dies once the orders are on the disk, and what one that starts at this time makes of them.
const later = async (
  now: number,
  change: (box: RunningBox) => void = () => {},
): Promise<{ box: RunningBox; carryOn: string }> => {
  const one = agent();
  const first = await runningBox(one, { around: failingLog.deadFrom(isOf('command'), 'after') });
  const lead = leadIn(first);
  await expect.poll(() => first.troubles.length).toBeGreaterThan(0);
  await first.sessions.close();
  const box = await runningBox(one, { in: first.folder, now: () => now });
  change(box);
  box.sessions.look();
  return { box, carryOn: await carryOnOf(box, lead) };
};

export const ordersAfterDeath = { isOf, come, later };
