import type { AgentProcess } from './agent-process.ts';
import { CompactStep } from './compact-step.ts';
import type { CurrentTurn } from './current-turn.ts';
import type { ModelChoice } from './model-choice.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { settingOf } from './setting-of.ts';
import { type RemovalAsked, WorktreeStep } from './worktree-step.ts';

export type { RemovalAsked };

export interface StepsBetweenParts {
  readonly parts: SessionParts;
  readonly log: SessionLog;
  readonly current: CurrentTurn;
  readonly process: AgentProcess;
  readonly choice: ModelChoice;
  readonly canCompact: boolean;
  // Whether no turn runs, and nothing of one is left to put right.
  readonly isFree: () => boolean;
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
}

// What a session does between two turns, while no other may begin.
export const stepsBetween = (its: StepsBetweenParts): StepsBetween => {
  const { parts, log, current, process, choice, canCompact, isFree, next, giveUp, dropAgent } = its;
  const compacting = new CompactStep({
    log,
    current,
    process,
    setting: () => (canCompact ? settingOf(parts.log, { sort: 'compact-at' }) : null) ?? undefined,
    isTooLarge: () => choice.isTooLarge,
    trouble: parts.trouble,
    giveUp,
    end: dropAgent,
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
  const isResting = (): boolean => isFree() && !compacting.isUnderWay && !worktree.removal.underWay;
  return { worktree, compacting, isResting };
};
