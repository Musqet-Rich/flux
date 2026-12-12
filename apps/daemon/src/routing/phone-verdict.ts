import type { EventPayloads, KnownEvent } from '@flux/protocol';

import type { TurnOutcome } from './turn-outcome.ts';

// What the router's phone rule (phone-rule.ts) tells the notifier about one event (ADR 0042 § 13).
// `flat`: today's rule decides. `mute`: the event never qualifies by itself (a routed session's
// own events, § 22, marked `child`, which not even the agent's `push: true` overrides, ADR 0061; a
// field marshal wake turn's notify, whose stamp waits for the turn's end). `push`: it
// qualifies when any of `on`'s triggers is enabled (`always`: a notice of the box's own, ADR 0061
// § 2.2, under `notifyOnAsk` alone), and
// pushes `message`.

export type PhoneVerdict =
  | { kind: 'flat' }
  | { kind: 'mute'; child?: true }
  | {
      kind: 'push';
      on: readonly ('ask' | 'idle' | 'done')[] | 'always';
      message: { type: string; summary: string };
      // A plain report (a `done` whose `needs:` is `none` or absent): progress, not "needs you"
      // (ADR 0060 § 1), whatever `on` says.
      progress?: true;
    };

export type PhoneRule = (event: KnownEvent) => PhoneVerdict;

// A session's open turn as the rule reads it (route-parts.ts): its sources, its notifies so far,
// and its outcome were it to end now.
export interface OpenTurn {
  sources: string[];
  notifies: readonly EventPayloads['notify'][];
  outcome: () => TurnOutcome | undefined;
}
