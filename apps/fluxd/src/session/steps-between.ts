import type { AgentProcess } from './agent-process.ts';
import { compactNotBegun } from './compact-not-begun.ts';
import { CompactStep } from './compact-step.ts';
import type { CurrentTurn } from './current-turn.ts';
import type { ModelChoice } from './model-choice.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { settingOf } from './setting-of.ts';
import type { WordsAfterCompact } from './words-after-compact.ts';
import { type RemovalAsked, WorktreeStep } from './worktree-step.ts';

export type { RemovalAsked };

export interface StepsBetweenParts {
  readonly parts: SessionParts;
  readonly log: SessionLog;
  readonly current: CurrentTurn;
  readonly process: AgentProcess;
  readonly afterCompact: WordsAfterCompact;
  readonly choice: ModelChoice;
  readonly canCompact: boolean;
  // Whether what a fluxd that is gone left open was looked for.
  readonly hasTakenUp: () => boolean;
  // Whether no turn runs, and nothing of one is known that is still to be put right.
  readonly isIdle: () => boolean;
  // Looks what is due. `again`: also at what was tried before.
  readonly next: (again: boolean) => void;
  readonly giveUp: (error: unknown) => void;
  // Ends the agent, and all that it had left running.
  readonly dropAgent: () => void;
}

export interface StepsBetween {
  readonly worktree: WorktreeStep;
  readonly compacting: CompactStep;
  // Whether neither they nor a turn are under way.
  readonly isResting: () => boolean;
  // The same, and no agent is here. In a session that another box has, nothing is left to be closed here.
  readonly isAtRest: () => boolean;
}

// What a session does between two turns, while no other may begin.
export const stepsBetween = (its: StepsBetweenParts): StepsBetween => {
  const { parts, log, current, process, choice, canCompact, isIdle, next, giveUp, dropAgent } = its;
  const isFree = (): boolean => its.hasTakenUp() && isIdle();
  const compacting = new CompactStep({
    log,
    current,
    process,
    afterCompact: its.afterCompact,
    setting: () => (canCompact ? settingOf(parts.log, { sort: 'compact-at' }) : null) ?? undefined,
    isTooLarge: () => choice.isTooLarge,
    trouble: parts.trouble,
    giveUp,
    end: dropAgent,
    notBegun: compactNotBegun(parts.log, log.session),
    over: () => {
      choice.mayFit();
      next(true);
    },
  });
  const worktree = new WorktreeStep({
    parts,
    log,
    // The agent may have opened a turn of its own while it compacts, and that one is over.
    isFree: () => isFree() && !compacting.isUnderWay,
    leave: () => process.end(),
    made: () => {
      next(true);
    },
    over: () => {
      // Without a message nobody has asked for anything, and it would get a new worktree at once.
      next(log.waiting().length > 0);
    },
  });
  const isQuiet = (): boolean => !compacting.isUnderWay && !worktree.removal.underWay;
  const isResting = (): boolean => isFree() && isQuiet();
  // A fluxd that is gone may have been making a worktree. In a deleted session nobody goes on with that.
  const isLeft = (): boolean =>
    log.state()?.doing === 'worktree' && log.isDeleted() && !worktree.isUnderWay;
  const isAtRest = (): boolean => {
    if (process.session || process.ending || !isIdle() || !isQuiet()) return false;
    const isDone = (log.state()?.doing ?? 'none') === 'none' || isLeft();
    return !log.isOurs() || (its.hasTakenUp() && isDone);
  };
  return { worktree, compacting, isResting, isAtRest };
};
