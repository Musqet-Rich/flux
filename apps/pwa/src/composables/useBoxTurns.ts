import type { FluxEvent } from '@flux/protocol';
import type { ComputedRef, Ref } from 'vue';
import { computed } from 'vue';

import { selfTurns } from '../store/self-turns.ts';
import type { WakeTurn } from '../store/wake-turns.ts';
import { wakeTurns } from '../store/wake-turns.ts';
import { useLogFold } from './useLogFold.ts';

// The turns the box started rather than the operator (ADR 0042 §§ 4, 7), as the session screen
// draws them: the messages of a `self` turn or a wake turn, and the wake turns its timeline folds.

export interface BoxTurns {
  // Whether a `msg.user` row is the box's own send: one a `self` turn took (store/self-turns),
  // or a wake turn's wake text (store/wake-turns), wherever it sits; shown as the box's, not as
  // the operator's bubble.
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
  // A copy only when the turns changed (the fold keeps one array and closes turns in place), so
  // the timeline refolds only then, not on every event.
  const version = computed(() => woke.value.version);
  let copied = -1;
  const wakes = computed<WakeTurn[]>((before) => {
    const at = version.value;
    if (view.value !== null) return [];
    if (before !== undefined && before.length > 0 && at === copied) return before;
    copied = at;
    return [...woke.value.turns];
  });
  const texts = computed(() => new Set(wakes.value.flatMap((turn) => turn.writes)));
  return {
    selfOf: (event) =>
      event.type === 'msg.user' &&
      (selfTurns.isSelfRow(own.value, event) || texts.value.has(event.seq)),
    wakes,
  };
};
