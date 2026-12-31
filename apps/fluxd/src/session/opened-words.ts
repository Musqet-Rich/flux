import type { TeamRole } from '@flux/protocol';

import { openLimit } from '../team/open-limit.ts';
import { team } from '../team/team.ts';
import type { ToolPlace } from './flux-tool.ts';
import { settingOf } from './setting-of.ts';

// Whom a manager opens.
export interface Under {
  readonly role: TeamRole;
  readonly name: string;
  readonly reportsTo: string;
}

const notManager =
  'Only the Director and its Leads open sessions, and this session is neither. Do the work yourself, or say what else is needed at the end of your turn.';

// How many of its places are taken.
const placesOf = ({ store }: ToolPlace, { name, reportsTo }: Under): string => {
  const open = team.openUnder(store, reportsTo).length;
  const limit = settingOf(store, { sort: 'team-limit' });
  const most = limit === null ? '' : ` of at most ${String(limit)}`;
  return `Open ${name}s under you: ${String(open)}${most}.`;
};

const minute = 60_000;

// An agent has no clock, so it is told how long that is too.
const enoughText = ({ store, log }: ToolPlace): string => {
  const now = log.now();
  const until = openLimit.until(store, now) ?? now;
  const minutes = Math.max(1, Math.ceil((until - now) / minute));
  const [hours, rest] = [Math.floor(minutes / 60), minutes % 60];
  const wait = `${hours > 0 ? `${String(hours)} h ` : ''}${String(rest)} min`;
  return `The sessions of this box have opened ${String(openLimit.most)} new ones within 24 hours, which is as many as they may. One more can be opened in ${wait}, from ${new Date(until).toISOString().slice(0, 16)}Z on. Until then give the work to a session that is there, or do it yourself, and do not try again before. The operator is told, and can open one at any time.`;
};

const whyRefused = (place: ToolPlace, under: Under, code: string): string => {
  if (code === 'opened_enough') return enoughText(place);
  const reasons = new Map([
    [
      'team_full',
      `${placesOf(place, under)} Give the work to one of them, or ask the operator to settle one that is done.`,
    ],
    ['wrong_agent', `An agent of that kind may not be a ${under.name}. Leave "agent" out.`],
    [
      'no_manager',
      'This session is settled or deleted, so none can report to it. Tell the operator.',
    ],
    ['not_a_lead', notManager],
    ['not_allowed', notManager],
    [
      'not_possible',
      'This box cannot start it like that: the folder is not there, or the message is too long.',
    ],
  ]);
  return (
    reasons.get(code) ??
    'This box could not do it. Try it once more, and if that fails too, tell the operator.'
  );
};

// What a manager is told of the places under it, and of why it got no more.
export const openedWords = { notManager, placesOf, whyRefused };
