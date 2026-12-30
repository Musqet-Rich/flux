import type { CommandResult, SessionRow } from '@flux/protocol';

import { team } from '../team/team.ts';
import type { ToolPlace } from './flux-tool.ts';
import { sendTargets } from './send-targets.ts';

type Mode = 'steer' | 'queue';
type State = SessionRow['state'];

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

// Until the operator has put this right it gets nothing, whatever is sent to it.
const forOperator = new Set<unknown>([
  'sign_in',
  'other_account',
  'no_answer',
  'no_agent',
  'unusable_agent',
]);

// When its agent gets it. `ahead`: how many wait before it.
const whenRead = (state: State, mode: Mode, ahead: number): string => {
  if (state?.run === 'needs_you' && forOperator.has(state.why)) {
    return 'It gets it only once the operator has put its account or its agent right. Tell the operator.';
  }
  if (state?.why === 'service') {
    return 'The service could not be reached for it, and it gets it once that works again.';
  }
  if (state?.run === 'waiting_for_account') {
    return 'It waits for an account, and gets it once it has one.';
  }
  const doing = state?.doing ?? 'none';
  if (doing === 'turn' && mode === 'steer') {
    return 'It reads it in the turn that runs, or right after that.';
  }
  if (doing === 'turn') return `It gets it after the turn that runs.${othersFirst(ahead)}`;
  if (doing === 'none' && ahead === 0) return 'It begins a turn with it.';
  return `It gets it as soon as it is ready for it.${othersFirst(ahead)}`;
};

const whyRefused = ({ store }: ToolPlace, { session }: SessionRow, code: string): string => {
  if (code === 'not_allowed') return 'You do not lead it any more.';
  const row = team.row(store, session);
  return row && team.isThere(row)
    ? 'This box could not do it. Try it once more, and if that fails too, tell the operator.'
    : 'It was deleted. Open another one for the work.';
};

// What the manager is told of one that it sent an order to.
const lineFor = (
  place: ToolPlace,
  { row, byOperator }: Target,
  { id, mode, result }: { id: string; mode: Mode; result: CommandResult | undefined },
): { readonly text: string; readonly isSent: boolean } => {
  const name = sendTargets.nameOf(row);
  if (result?.state === 'refused' || result?.state === 'failed') {
    const why = whyRefused(place, row, result.code ?? '');
    return { text: `${name}: not sent. ${why}`, isSent: false };
  }
  // Without a result the log may be closed by now, and must not be read.
  const ahead = (): number =>
    place.store.queue(row.session).findIndex(({ body }) => body.id === id);
  const words = result
    ? `delivered. ${whenRead(row.state, mode, Math.max(ahead(), 0))}`
    : 'saved, and it gets it as soon as this box can. Do not send it again.';
  const again = byOperator ? ' The operator stopped it. This starts it again.' : '';
  return { text: `${name}: ${words}${again}`, isSent: true };
};

export const sentWords = { lookAt, lineFor };
