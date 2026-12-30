import type { CommandResult, SessionRow } from '@flux/protocol';

import { team } from '../team/team.ts';
import type { ToolPlace } from './flux-tool.ts';
import { freshWords } from './fresh-words.ts';
import { isForOperator } from './is-for-operator.ts';
import { sendTargets } from './send-targets.ts';

// `to know`: it is only to be known, and starts nothing.
type Mode = 'steer' | 'queue' | 'to know';
type State = SessionRow['state'];

export interface Sent {
  readonly id: string;
  readonly mode: Mode;
  readonly result: CommandResult | undefined;
  // Its context was to be cleared first.
  readonly isFresh?: boolean;
}

// A session right before it gets an order.
export interface Target {
  readonly row: SessionRow;
  // The operator stopped it, and nobody has had it go on since.
  readonly byOperator: boolean;
}

const lookAt = (place: ToolPlace, row: SessionRow): Target => ({
  row,
  byOperator: sendTargets.isStopped(place, row.session),
});

const othersFirst = (count: number): string => {
  if (count === 0) return '';
  return count === 1 ? ' One other message goes first.' : ` ${String(count)} others go first.`;
};

const inTurn = 'It reads it in the turn that runs, or right after that.';
const begins = 'It begins a turn with it.';
// With these its agent has it as good as now, so there is no time left to withdraw it.
const atOnce = new Set([inTurn, begins]);

// When its agent gets it. `ahead`: how many wait before it.
const whenRead = (state: State, mode: Mode, ahead: number): string => {
  if (isForOperator({ state })) {
    return 'It gets it only once the operator has put its account or its agent right. Tell the operator.';
  }
  if (state?.why === 'service') {
    return 'The service could not be reached for it, and it gets it once that works again.';
  }
  if (state?.run === 'waiting_for_account') {
    return 'It waits for an account, and gets it once it has one.';
  }
  const doing = state?.doing ?? 'none';
  if (doing === 'turn' && mode === 'steer') return inTurn;
  if (doing === 'turn') return `It gets it after the turn that runs.${othersFirst(ahead)}`;
  if (doing === 'none' && ahead === 0) return begins;
  return `It gets it as soon as it is ready for it.${othersFirst(ahead)}`;
};

const whyRefused = (place: ToolPlace, its: SessionRow, code: string): string => {
  const { store } = place;
  const { session } = its;
  const why = freshWords.whyNot(place, its, code);
  if (why !== undefined) return why;
  if (code === 'not_allowed') return 'You do not lead it any more.';
  const row = team.row(store, session);
  return row && team.isThere(row)
    ? 'This box could not do it. Try it once more, and if that fails too, tell the operator.'
    : 'It was deleted. Open another one for the work.';
};

const saved = 'saved, and it gets it as soon as this box can.';
const stillLooks =
  'not decided yet. Flux still looks whether its context can be cleared. If so it gets the order then, and if not nothing is done.';

const takeBack = (id: string): string => `Until then you can withdraw it as ${id}.`;

// Only of one whose result is there: without it the log may be closed by now, and must not be read.
const deliveredTo = (
  { store }: ToolPlace,
  { session, state }: SessionRow,
  { id, mode }: { id: string; mode: Mode },
): string => {
  if (mode === 'to know') {
    return `saved. It gets it with the next message that begins a turn, and does nothing for it before. ${takeBack(id)}`;
  }
  const ahead = store.queue(session).findIndex(({ body }) => body.id === id);
  const when = whenRead(state, mode, Math.max(ahead, 0));
  const isWaiting = ahead !== -1 && !atOnce.has(when);
  return `delivered. ${when}${isWaiting ? ` ${takeBack(id)}` : ''}`;
};

// What the manager is told of one that it sent an order to.
const lineFor = (
  place: ToolPlace,
  { row, byOperator }: Target,
  { id, mode, result, isFresh = false }: Sent,
): { readonly text: string; readonly isSent: boolean } => {
  const name = sendTargets.nameOf(row);
  if (result?.state === 'refused' || result?.state === 'failed') {
    const why = whyRefused(place, row, result.code ?? '');
    return { text: `${name}: not sent. ${why}`, isSent: false };
  }
  const again =
    byOperator && mode !== 'to know' ? ' The operator stopped it. This starts it again.' : '';
  const words = result
    ? `${deliveredTo(place, row, { id, mode })}${freshWords.cleared(place, row, result)}`
    : `${isFresh ? stillLooks : saved} Do not send it again. ${takeBack(id)}`;
  return { text: `${name}: ${words}${again}`, isSent: true };
};

export const sentWords = { lookAt, lineFor };
