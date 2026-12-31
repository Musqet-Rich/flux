import type { Random } from '../src/log/test/random.ts';
import type { Github } from '../src/pull-requests/open-github.ts';
import type { Seen, SeenDetails } from '../src/pull-requests/pull-request-answer.ts';
import { detailsAs, seenAs } from './hand-github.ts';

interface Shown {
  readonly seen: Seen;
  readonly details: SeenDetails;
}

export interface TrialGithub {
  // For one fluxd.
  readonly open: () => Github;
  // All that it ever said of each, by its id, and `no answer` if it said nothing at all.
  readonly said: ReadonlyMap<string, ReadonlySet<string>>;
}

interface Parts {
  readonly dice: Random;
  readonly now: () => number;
  // From then on all checks pass, and it always answers.
  readonly isCalm: () => boolean;
}

const passed: Shown = {
  seen: seenAs({ checks: 'passed' }),
  details: detailsAs({ build: 'passed' }, { isMergeable: true }),
};
const running: Shown = {
  seen: seenAs({ checks: 'running' }),
  details: detailsAs({ build: 'running' }, { isMergeable: true }),
};
const failed: Shown = {
  seen: seenAs({ checks: 'failed' }),
  details: detailsAs({ build: 'failed' }),
};

// What one look says in the words that an agent is told it in.
const wordsOf = ({ seen, details }: Shown): string => {
  if (seen.state !== 'open') return seen.state;
  if (details.hasConflicts) return 'conflicts';
  return seen.review === 'changes' ? 'changes' : (seen.checks ?? 'untested');
};

// How it stands at the next look.
const next = (dice: Random, now: number, before: Shown): Shown => {
  const { seen, details } = before;
  return dice.pick<() => Shown>([
    () => before,
    () => before,
    () => before,
    () => before,
    () => before,
    () => before,
    () => running,
    () => passed,
    () => passed,
    () => failed,
    () => ({ seen: seenAs({ checks: null }), details: detailsAs() }),
    () => ({ seen: { ...seen, state: dice.pick<Seen['state']>(['merged', 'closed']) }, details }),
    () => ({ seen, details: { ...details, hasConflicts: true, isMergeable: false } }),
    () => ({ seen: { ...seen, review: 'changes' }, details: { ...details, changesAt: now } }),
  ])();
};

// A GitHub whose pull requests change by chance from one question to the next, and that does not always
// answer.
export const trialGithub = ({ dice, now, isCalm }: Parts): TrialGithub => {
  const [all, said] = [new Map<string, Shown>(), new Map<string, Set<string>>()];
  const note = (id: string, words: string): void => {
    said.set(id, (said.get(id) ?? new Set()).add(words));
  };
  const look = (id: string): Shown => {
    const before = all.get(id) ?? running;
    const isOpen = before.seen.state === 'open';
    const calm = isOpen ? passed : before;
    const shown = isCalm() || !isOpen ? calm : next(dice, now(), before);
    all.set(id, shown);
    note(id, wordsOf(shown));
    return shown;
  };
  const ask: Github['ask'] = (ids) => {
    if (!isCalm() && dice.below(15) === 0) {
      for (const id of ids) note(id, 'no answer');
      return Promise.resolve(dice.pick(['no_answer', 'no_answer', 'limited', 'signed_out']));
    }
    const shown = ids.map((id) => [id, look(id)] as const);
    return Promise.resolve({
      seen: new Map(shown.map(([id, { seen }]) => [id, seen])),
      details: new Map(shown.map(([id, { details }]) => [id, details])),
      refused: new Set(),
    });
  };
  return { said, open: () => ({ ask, close: () => {} }) };
};
