import type { Standing } from './standing.ts';

export type GroupName = 'needs' | 'working' | 'snoozed' | 'settled';

const groups: Readonly<Record<Standing, GroupName>> = {
  needs_you: 'needs',
  finished: 'needs',
  starting: 'working',
  working: 'working',
  waiting: 'working',
  moving: 'working',
  snoozed: 'snoozed',
  settled: 'settled',
};

// The part of the list a session belongs in.
export const groupOf = (standing: Standing): GroupName => groups[standing];
