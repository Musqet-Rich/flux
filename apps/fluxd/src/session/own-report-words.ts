import type { ReportCode } from '@flux/protocol';

import type { OwnReport, Stopper } from './own-report.ts';
import { type SaidOfTurn, turnReport } from './turn-report.ts';

// A message that waits until somebody says so.
export interface Held {
  readonly isOperators: boolean;
  readonly text: string;
  // How many came with it.
  readonly files: number;
}

export interface Around {
  readonly stoppedBy?: Stopper | undefined;
  // Flux sends what waits by itself.
  readonly goesOn: boolean;
  // What waits goes next, and not the work that was cut.
  readonly isLeft?: boolean;
  readonly held: readonly Held[];
}

type Words = Pick<SaidOfTurn, 'status' | 'next'>;

const lookThen = 'Read the end of its chat, then send it a message to go on.';
const afterAnswer = 'What waits in it goes on once that is put right. You cannot do that for them.';
const goesOnWithMessage = 'It goes on once somebody sends it a message.';

// Only what each code means. What went wrong stands in the chat of the session: the words of an error
// can hold a key.
const words: Readonly<Record<Exclude<ReportCode, 'stopped' | 'service'>, Words>> = {
  failed: { status: 'Its last turn failed. What went wrong is in its chat.', next: lookThen },
  failed_again: {
    status:
      'At least three of its turns failed for the same reason, and none finished since. What went wrong is in its chat.',
    next: 'Have the operator look at it before you send it more work. Flux reports it again only if something that is sent to it fails too.',
  },
  cut: {
    status: 'Its work was cut off, and Flux cannot tell how far it came.',
    next: 'Send it a message to look how far it came, and then to go on.',
  },
  worktree_failed: {
    status: 'Its worktree could not be made. What went wrong is in its chat.',
    next: lookThen,
  },
  held: {
    status: 'Messages are held in it, as they may be out of date by now.',
    next: 'Send it again what still holds.',
  },
  away: {
    status: 'Its box was away, and it does not go on before somebody says so.',
    next: 'Send it a message to go on, if its work is still wanted.',
  },
  context_full: {
    status: 'Its context is full, and compacting leaves too little room for its model.',
    next: 'It needs a cleared context, or a model with room for more.',
  },
  sign_in: {
    status: 'Its agent would use another sign-in, and only the operator can say yes or no to that.',
    next: afterAnswer,
  },
  other_account: {
    status:
      'Its box is signed in to another account than the one that is picked, so nothing is sent.',
    next: afterAnswer,
  },
  no_answer: {
    status: 'Its agent does not say which account it uses, so nothing is sent.',
    next: afterAnswer,
  },
  no_agent: { status: 'Its box has nothing that can run its agent.', next: afterAnswer },
  unusable_agent: {
    status: 'The agent on its box cannot be used. Why is in its chat.',
    next: afterAnswer,
  },
  // These come with the end of a turn, which says more.
  question: { status: 'It has a question.' },
  no_account: { status: 'No account can be used now.' },
  no_report: { status: 'It ended without a report.' },
  compacted: { status: 'Its context was compacted.' },
};

const stopped: Readonly<Record<Stopper, Words>> = {
  operator: { status: 'Stopped by the operator.', next: 'Leave it unless they ask.' },
  manager: { status: 'Stopped by its manager.', next: goesOnWithMessage },
  director: { status: 'Stopped by the Director.', next: 'Leave it unless the Director asks.' },
};

const ofService = (
  needs: OwnReport['needs'],
  { goesOn, isLeft }: Pick<Around, 'goesOn' | 'isLeft'>,
): Words => {
  const status = 'The service cannot be reached, so its work stopped.';
  const tries = 'It tries again by itself every few minutes, and goes on when that works.';
  if (needs === 'none') return { status, next: tries };
  if (isLeft === true) {
    return {
      status: 'The service cannot be reached, and Flux does not try its last work again by itself.',
      next: 'What waits in it goes next. Send it that work again if it is still wanted.',
    };
  }
  return goesOn
    ? { status: 'The service has not been reached for two hours.', next: tries }
    : {
        status: 'The service failed three turns in a row, and each may have cost money.',
        next: 'It does not try again by itself. Send it a message once it is to try.',
      };
};

const wordsOf = ({ code, needs }: OwnReport, { stoppedBy, ...around }: Around): Words => {
  if (code === 'stopped') return stopped[stoppedBy ?? 'manager'];
  return code === 'service' ? ofService(needs, around) : words[code];
};

const lineOf = ({ isOperators, text, files }: Held): string => {
  const who = isOperators ? 'From the operator' : 'From a manager';
  return `- ${who}${files === 0 ? '' : ` (files: ${String(files)})`}: ${text}`;
};

const more = (count: number): string => `- and ${String(count)} more, in its queue`;

// So that its manager can send them again. Each stands there whole or is only counted.
const withHeld = (said: Words, held: readonly Held[]): Words => {
  if (held.length === 0) return said;
  const lines = [said.status, '', 'It has not read these, and they are held:'];
  const room = turnReport.most - (said.next ?? '').length - more(held.length).length - 1;
  let left = 0;
  for (const item of held) {
    const line = lineOf(item);
    if ([...lines, line].join('\n').length > room) left += 1;
    else lines.push(line);
  }
  return { ...said, status: [...lines, ...(left === 0 ? [] : [more(left)])].join('\n') };
};

// A report of Flux's own, in plain words, and never longer than a report may be.
export const ownReportWords = (report: OwnReport, around: Around): SaidOfTurn => ({
  ...report,
  ...withHeld(wordsOf(report, around), around.held),
});
