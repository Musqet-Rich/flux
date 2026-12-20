import type { PrChanged } from '@flux/protocol';

import type { EventView } from './event-view.ts';

// A watched pull request changed on GitHub (`pr.changed`, ADR 0045): one line naming the PR and
// what happened, a tap through to the PR, and a tone for the outcome. `change` and
// `reviewState` are open sets, so a value this build does not know is shown as the box wrote it.

const reviewWords: Record<string, string> = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes requested',
  COMMENTED: 'reviewed',
};

const shortSha = (sha: string): string => sha.slice(0, 7);

const what = (p: PrChanged): { text: string; tone: EventView['tone'] } => {
  if (p.change === 'merged') return { text: 'merged', tone: 'ok' };
  if (p.change === 'closed') return { text: 'closed without merging', tone: 'warn' };
  if (p.change === 'checks_passed') return { text: 'checks passed', tone: 'ok' };
  if (p.change === 'checks_failed') {
    const names = p.failedChecks ?? [];
    return {
      text: `checks failed${names.length > 0 ? `: ${names.join(', ')}` : ''}`,
      tone: 'error',
    };
  }
  if (p.change === 'review') {
    const state = p.reviewState ?? '';
    // The reviewer is whose review was dismissed, not who dismissed it.
    if (state === 'DISMISSED')
      return { text: `review by ${p.reviewer ?? '?'} dismissed`, tone: null };
    const words = reviewWords[state] ?? state.toLowerCase().replaceAll('_', ' ');
    const by = p.reviewer === undefined || p.reviewer === '' ? '' : ` by ${p.reviewer}`;
    return { text: `${words}${by}`, tone: state === 'CHANGES_REQUESTED' ? 'warn' : null };
  }
  if (p.change === 'conflict') return { text: 'has a merge conflict', tone: 'warn' };
  if (p.change === 'head') return { text: `new head ${shortSha(p.headSha)}`, tone: null };
  return { text: p.change.replaceAll('_', ' '), tone: null };
};

export const describePrChange = (p: PrChanged): EventView => {
  const { text, tone } = what(p);
  return {
    kind: 'link',
    text: `Pull request #${p.number} ${text} · ${p.repo}`,
    detail: undefined,
    tone,
    href: p.url,
    icon: 'pullRequest',
  };
};
