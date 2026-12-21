import type { EventPayloads } from '@flux/protocol';

import type { PhoneJudge } from './phone-rule.ts';
import { phoneRule } from './phone-rule.ts';
import type { OpenTurn } from './phone-verdict.ts';
import { replyQuestion } from '../reply-question.ts';
import { legacyNotify } from './legacy-notify.ts';
import { relayMarks } from './relay-marks.ts';
import { routeTurn } from './route-turn.ts';
import type { PartsOptions } from './turn-sources.ts';
import { turnSources } from './turn-sources.ts';
import type { TurnTally } from './turn-tally.ts';

// The phone rule (phone-rule.ts) over the router's tallies (route-parts.ts): it reads a session's
// open turn through `peek`, and a top manager's send from an `operator` turn marks a relay
// (`acted`, relay-marks.ts).

export interface PhoneParts extends PhoneJudge {
  acted: (acted: EventPayloads['manager.acted']) => void;
}

export const phoneParts = (
  o: PartsOptions,
  tallies: ReadonlyMap<string, TurnTally>,
): PhoneParts => {
  const peek = (session: string): OpenTurn | null => {
    const t = tallies.get(session);
    if (t?.open !== true) return null;
    const sources = turnSources.sourcesOf(o, session, t);
    const { notifies, pushed } = t;
    const asks = replyQuestion({ text: t.after, notifies }) !== null;
    return {
      sources,
      notifies,
      pushed,
      asks,
      outcome: () => legacyNotify.of(routeTurn.outcome(o, session, t), t),
    };
  };
  return {
    ...phoneRule({ ...o, peek }),
    acted: (acted) => {
      relayMarks.sent(o.marks, o.tree(), acted, peek(acted.actor)?.sources ?? null);
    },
  };
};
