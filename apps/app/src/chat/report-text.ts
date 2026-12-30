import type { Report, ReportCode } from '@flux/protocol';

const kinds: Readonly<Record<Report['kind'], string>> = {
  progress: 'progress',
  done: 'done',
  blocked: 'blocked',
  question: 'a question',
  stopped: 'stopped',
};
const needs: Readonly<Record<Report['needs'], string>> = {
  none: 'needs nobody',
  manager: 'needs its manager',
  operator: 'needs you',
};

// Why Flux wrote it. A map, as a box may send any code.
const reasons: ReadonlyMap<string, string> = new Map(
  Object.entries({
    question: 'its turn ended with a question',
    failed: 'its last turn failed',
    failed_again: 'several turns in a row failed for the same reason',
    cut: 'its work was cut off',
    worktree_failed: 'its worktree could not be made',
    held: 'messages are held in it',
    away: 'its box was away',
    context_full: 'its context is full',
    sign_in: 'another sign-in was found',
    other_account: 'its box is signed in to another account',
    no_answer: 'its agent does not say which account it uses',
    service: 'the service cannot be reached',
    no_account: 'no account can be used',
    no_agent: 'its box has nothing that can run its agent',
    unusable_agent: 'the agent on its box cannot be used',
    no_report: 'the agent ended without one',
    stopped: 'somebody stopped it',
    compacted: 'its turn ended with compacting',
  } satisfies Record<ReportCode, string>),
);

const about = (report: Pick<Report, 'kind' | 'needs'>): string =>
  `${kinds[report.kind]}, ${needs[report.needs]}`;

// Nothing for one that the agent wrote.
const byFlux = ({ code }: Pick<Report, 'code'>): string | undefined => {
  if (typeof code !== 'string') return undefined;
  const reason = reasons.get(code);
  return `Flux wrote this report${reason === undefined ? '' : `, as ${reason}`}.`;
};

export const reportText = { about, byFlux };
