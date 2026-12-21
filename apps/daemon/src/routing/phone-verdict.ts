import type { KnownEvent } from '@flux/protocol';

import type { TurnOutcome } from './turn-outcome.ts';

// What the router's phone rule (phone-rule.ts) tells the notifier about one event (ADR 0042 § 13).
// `flat`: today's rule decides (`wake`: the end of a wake turn the operator joined, whose crash is
// delivery's to page, manager-down.ts, not the notifier's). `mute`: the event never qualifies by itself (a routed session's
// own events, § 22, marked `child`; a top manager's wake turn's end with nothing of the box's own
// to say). `push`: it qualifies when any of `on`'s triggers is enabled (`always`: a notice of the
// box's own, ADR 0061 § 2.2, under `notifyOnAsk` alone), and pushes `message`.

export type PhoneVerdict =
  | { kind: 'flat'; wake?: true }
  | { kind: 'mute'; child?: true }
  | {
      kind: 'push';
      on: readonly ('idle' | 'done')[] | 'always';
      message: { type: string; summary: string };
    };

export type PhoneRule = (event: KnownEvent) => PhoneVerdict;

// A session's open turn as the rule reads it (route-parts.ts): its sources, whether the agent
// rang with flux_push in it (turn-tally.ts `pushed`), and its outcome were it to end now.
export interface OpenTurn {
  sources: string[];
  pushed: boolean;
  outcome: () => TurnOutcome | undefined;
}
