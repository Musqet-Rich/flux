import type { ReportCode } from '@flux/protocol';

import type { SaidOfTurn } from './turn-report.ts';

// As `session.state` has it.
interface Stands {
  readonly run?: unknown;
  readonly why?: unknown;
}

// What is written of a session in one go, and what its log says of the time before that.
export interface Halt {
  readonly before: Stands;
  readonly after: Stands;
  // How a turn ended with it. Nothing if none did.
  readonly ended?: unknown;
  // Something goes on by itself: a message that waits, or one that the agent still holds.
  readonly goesOn: boolean;
  // Somebody's Stop came to its end with it.
  readonly isStopped: boolean;
  // Nobody if that person or another one has started it again since.
  readonly stoppedBy?: Stopper | undefined;
  // Of a failed turn that nobody was told of: whether it is the third in a row for the same reason, or one
  // more after that: `again` if somebody has sent it something since, `more` if only Flux had it go on.
  readonly failed?: 'some' | 'third' | 'again' | 'more' | undefined;
  // Of a turn that the service ended: whether the one before was ended by it as well.
  readonly isStillOut?: boolean | undefined;
}

// `director`: above the manager of this session.
export type Stopper = 'operator' | 'manager' | 'director';

export type OwnReport = Pick<SaidOfTurn, 'kind' | 'needs'> & { readonly code: ReportCode };

// What nobody but the operator can put right, by `why`.
const forOperator = new Map<unknown, ReportCode>([
  ['sign_in', 'sign_in'],
  ['other_account', 'other_account'],
  ['no_answer', 'no_answer'],
  ['no_agent', 'no_agent'],
  ['unusable_agent', 'unusable_agent'],
]);

const forManager = new Map<unknown, ReportCode>([
  ['cut', 'cut'],
  ['worktree_failed', 'worktree_failed'],
  ['held', 'held'],
  ['away', 'away'],
  ['context_full', 'context_full'],
]);

const says = (code: ReportCode, needs: OwnReport['needs']): OwnReport => ({
  kind: 'stopped',
  needs,
  code,
});

// It needs somebody from now on, for something that it did not need them for before.
const isNewIn = ({ before, after }: Halt): boolean =>
  after.run === 'needs_you' && (before.run !== 'needs_you' || before.why !== after.why);

const ofFailed = ({ failed, goesOn, after }: Halt): OwnReport | undefined => {
  if (failed === undefined) return undefined;
  if (failed === 'third') return says('failed_again', 'operator');
  const isOver = after.run === 'needs_you' && !goesOn;
  if (failed === 'more' || !isOver) return undefined;
  return failed === 'again' ? says('failed_again', 'operator') : says('failed', 'manager');
};

// Flux tries again by itself, so its manager hears of it when it begins, which only informs, and when
// somebody is needed.
const ofService = (halt: Halt): OwnReport | undefined => {
  if (isNewIn(halt)) return says('service', 'manager');
  return halt.isStillOut === true || halt.after.run === 'needs_you'
    ? undefined
    : { ...says('service', 'none'), kind: 'progress' };
};

const ofNeed = (halt: Halt): OwnReport | undefined => {
  if (!isNewIn(halt)) return undefined;
  const { why } = halt.after;
  const forIt = forOperator.get(why);
  if (forIt !== undefined) return says(forIt, 'operator');
  const code = forManager.get(why);
  return code === undefined ? undefined : says(code, 'manager');
};

// What Flux itself reports of a session that comes to a halt, if its agent did not (6-director, 2 and
// 3.3). Nothing if it goes on, or if its manager was told already.
export const ownReport = (halt: Halt): OwnReport | undefined => {
  if (halt.isStopped) return halt.stoppedBy && says('stopped', 'none');
  // The turn itself says what there is to say. One that only closes what a failed one left may be the
  // first to say that nothing goes on.
  if (halt.ended === 'finished') return halt.after.why === 'failed' ? ofFailed(halt) : undefined;
  if (halt.ended === 'stopped') return undefined;
  if (halt.ended === 'failed') return ofFailed(halt);
  if (halt.ended === 'out' && halt.after.why === 'service') return ofService(halt);
  return ofNeed(halt);
};
