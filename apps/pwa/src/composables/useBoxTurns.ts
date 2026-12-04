import type { FluxEvent } from '@flux/protocol';
import type { ComputedRef, Ref } from 'vue';
import { computed } from 'vue';

import { selfTurns } from '../store/self-turns.ts';
import type { WakeTurn } from '../store/wake-turns.ts';
import { wakeTurns } from '../store/wake-turns.ts';
import { useLogFold } from './useLogFold.ts';

// The turns the box started rather than the operator (ADR 0042 §§ 4, 7), as the session screen
// draws them: the messages of a `self` turn, and the wake turns its timeline folds.

export interface BoxTurns {
  // Whether a `msg.user` row is the box's own send, its turn `self` (store/self-turns, ADR 0042
  // § 4): shown as the box's, not as the operator's bubble.
  selfOf: (event: FluxEvent) => boolean;
  // Main's wake turns (store/wake-turns, ADR 0042 § 7), for the timeline to fold; none in a task's
  // chat, whose rows are no turn's.
  wakes: ComputedRef<WakeTurn[]>;
}

export const useBoxTurns = (
  events: () => readonly FluxEvent[],
  view: Ref<string | null>,
): BoxTurns => {
  const own = useLogFold(events, selfTurns.fold);
  const woke = useLogFold(events, wakeTurns.fold);
  return {
    selfOf: (event) => selfTurns.isSelfRow(own.value, event),
    // A copy, so the timeline sees a change: the fold keeps one array and closes turns in place.
    wakes: computed(() => (view.value === null ? [...woke.value.turns] : [])),
  };
};
