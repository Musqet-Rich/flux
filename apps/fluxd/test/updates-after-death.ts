import { expect } from 'vitest';

import type { Draft } from '../src/log/log-store.ts';
import { failingLog } from './failing-log.ts';
import { mortalBox } from './mortal-box.ts';
import { readIn } from './read-in.ts';
import type { RunningBox } from './start-box.ts';
import { updatingLead } from './updating-lead.ts';

type IsIt = (drafts: readonly Draft[]) => boolean;

// A write of this kind that has to do with that.
const isOf =
  (kind: string, words: string): IsIt =>
  (drafts) =>
    drafts.some((one) => one.kind === kind && JSON.stringify(one).includes(words));

// How the Builder stands once fluxd has died at this write and the Lead has carried on, and what that was
// told.
const come = async (
  isIt: IsIt,
  when: 'before' | 'after',
): Promise<{ box: RunningBox; carryOn: string }> => {
  const lives = [failingLog.deadFrom(isIt, when)];
  const mortal = await mortalBox(updatingLead.agent(), (store) => lives.shift()?.(store) ?? store);
  const lead = updatingLead.lead(mortal.box());
  await expect.poll(() => mortal.box().troubles.length).toBeGreaterThan(0);
  await mortal.killAndStart();
  const box = mortal.box();
  await box.turns(lead, 2);
  return { box, carryOn: readIn(box, lead)[1]?.[0] ?? '' };
};

export const updatesAfterDeath = { isOf, come };
