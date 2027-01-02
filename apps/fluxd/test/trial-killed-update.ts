import type { BoxUpdate } from '@flux/protocol';

import type { saidUpdate } from '../src/update/said-update.ts';
import type { TrialVersions } from './trial-versions.ts';

type Said = ReturnType<typeof saidUpdate.last>;

const underWay: ReadonlySet<BoxUpdate['state']> = new Set([
  'looking',
  'loading',
  'waiting',
  'restarting',
]);

// What the next fluxd has to say of an update that was under way when the last one was killed: that it was done
// if its version is the one that runs now, and else that it came to nothing.
const due = (
  { body: { version }, time }: NonNullable<Said>,
  { version: runs, went }: ReturnType<TrialVersions['inForce']>,
): Pick<BoxUpdate, 'state' | 'version'> => {
  if (version === runs) return { state: 'updated', version };
  // Of the moment of a way back nobody can tell which of the two was first.
  const isOfTheBack = went !== undefined && version === went.from && time <= went.since;
  return { state: isOfTheBack ? 'taken_back' : 'failed', version: version ?? null };
};

// What is wrong with what it says. Nothing at all if no update was under way at the kill.
export const trialKilledUpdate = (
  left: Said,
  now: Said,
  inForce: ReturnType<TrialVersions['inForce']>,
): string[] | undefined => {
  if (left === undefined || !underWay.has(left.body.state)) return undefined;
  const { state, version } = due(left, inForce);
  if (now?.body.state === state && (now.body.version ?? null) === version) return [];
  return [`killed while an update was ${left.body.state}, it says ${JSON.stringify(now?.body)}`];
};
