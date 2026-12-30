import type { RefusedCode, SessionRow } from '@flux/protocol';

import { team } from '../team/team.ts';
import { whyNoPlace } from '../team/why-no-place.ts';
import { whyNotClosed } from '../team/why-not-closed.ts';
import type { ToolPlace } from './flux-tool.ts';
import { needWords } from './need-words.ts';
import { sendTargets } from './send-targets.ts';
import { settingOf } from './setting-of.ts';
import type { UpdateWishes } from './update-wishes.ts';

// Why what is wanted would be refused as things stand. Asked first, so that nothing is stopped for what
// cannot be done.
const ahead = (
  { store }: ToolPlace,
  row: SessionRow,
  { closed, isStop }: UpdateWishes,
): RefusedCode | undefined => {
  if (closed === undefined || closed === !team.isOpen(row)) return undefined;
  return closed ? whyNotClosed(store, row, isStop) : whyNoPlace(store, row);
};

const waitWords = (place: ToolPlace, { session }: SessionRow): string => {
  const { store } = place;
  const waiting = store.queue(session).map(({ body }) => body);
  const orders = waiting.filter(({ from }) => from.startsWith('session:')).map(({ id }) => id);
  const others = waiting.length - orders.length;
  // One that the operator stopped is not to go on because its manager wants it closed.
  const orWork = sendTargets.isStopped(place, session) ? '' : ', or let it work on them first';
  return [
    'Messages wait for it.',
    ...(orders.length === 0
      ? []
      : [`Of its managers: ${orders.join(', ')}. Withdraw them with flux_send${orWork}.`]),
    ...(others === 0
      ? []
      : [
          `Of the operator or of Flux: ${String(others)}. You cannot withdraw these, so leave it open.`,
        ]),
  ].join(' ');
};

const builderWords = ({ store }: ToolPlace, { session }: SessionRow): string =>
  `It still has open Builders: ${team
    .openUnder(store, session)
    .map((one) => sendTargets.nameOf(one))
    .join('; ')}. Close them first.`;

const fullWords = ({ store }: ToolPlace, { reportsTo }: SessionRow): string => {
  const open = team.openUnder(store, reportsTo ?? '').length;
  const limit = String(settingOf(store, { sort: 'team-limit' }));
  return `Open there: ${String(open)} of at most ${limit}. Close one that is done first, or ask the operator.`;
};

// Why a session was not closed or brought back, in words that say what to do. It goes by how the session
// stands now.
const words = (place: ToolPlace, session: string, code: string): string => {
  const row = team.row(place.store, session);
  if (!row || !team.isThere(row)) return 'It was deleted.';
  switch (code) {
    case 'in_turn': {
      return 'It is at work. Let it finish, or give "stop" as well.';
    }
    case 'messages_wait': {
      return waitWords(place, row);
    }
    case 'needs_somebody': {
      return needWords(place, row);
    }
    case 'has_builders': {
      return builderWords(place, row);
    }
    case 'team_full': {
      return fullWords(place, row);
    }
    case 'no_manager': {
      return 'The Lead that it reports to is settled or deleted. Bring that one back first.';
    }
    case 'not_allowed': {
      return 'You do not lead it any more.';
    }
    default: {
      return 'This box could not do it. Try it once more, and if that fails too, tell the operator.';
    }
  }
};

export const whyNotUpdated = { ahead, words };
