import { lookAlways } from './look-always.ts';
import type { RunningBox } from './start-box.ts';
import { teamIn } from './team-world.ts';

// A Lead that begins with this message.
export const openingLead = (box: RunningBox, text: string): string => {
  const team = teamIn(box.store);
  team.direct(team.add('boss'));
  lookAlways(box);
  return box.open(text, { reportsTo: 'director' }).session;
};

// The titles of those that were opened under it, in order.
export const openedUnder = ({ bodies }: RunningBox, lead: string): string[] =>
  bodies('session.created')
    .filter(({ reportsTo }) => reportsTo === lead)
    .map(({ title }) => title);
