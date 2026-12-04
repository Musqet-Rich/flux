import type { EventPayloads, RpcMethods, TokenUsage } from '@flux/protocol';
import { fluxEvent } from '@flux/protocol';

import { claudeCost } from './claude/claude-cost.ts';
import type { SessionRecord } from './create-session-store.ts';
import type { HandlerContext } from './handler-context.ts';

// sessions.cost (protocol.md § 7): the session's `turn.ended` events, folded. pi and opencode log
// each turn's own `costUsd`, summed. A Claude session is folded from its running total
// (claude-cost.ts), `totalCostUsd`, or `costUsd` on a row logged before that field existed: each
// turn adds its step from the total before it, and a clear starts a new total. The total is what
// Claude says the session cost, including a turn whose own figure was lost with its process, and
// it is what logs already on disk hold. A new total that reaches the old one by its first turn,
// with no clear between, is read as a step (claude-cost.ts): a resume that fails into a fresh
// session, or old logs from a Claude that did not carry its total across a resume.

type Result = RpcMethods['sessions.cost']['result'];

const usageKeys = ['input', 'output', 'cacheRead', 'cacheWrite'] as const;

interface Fold extends Result {
  // The Claude running total last logged, the base the next turn's step is taken from.
  total: number;
}

const add = (fold: Fold, payload: EventPayloads['turn.ended'], claude: boolean): void => {
  fold.turns += 1;
  for (const key of usageKeys) fold.usage[key] += payload.usage?.[key] ?? 0;
  if (!claude) {
    fold.costUsd += payload.costUsd ?? 0;
    return;
  }
  const total = payload.totalCostUsd ?? payload.costUsd;
  if (total === undefined) return;
  fold.costUsd += claudeCost.step(fold.total, total);
  fold.total = total;
};

export const sessionCost = (
  log: HandlerContext['log'],
  record: Pick<SessionRecord, 'session' | 'harness'>,
): Result => {
  const claude = record.harness === 'claude';
  const usage: TokenUsage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const fold: Fold = { costUsd: 0, usage, turns: 0, total: 0 };
  let since = 0;
  for (;;) {
    const page = log.read(record.session, since);
    for (const event of page.events) {
      if (!fluxEvent.isKnown(event)) continue;
      if (event.type === 'session.cleared') fold.total = 0;
      if (event.type === 'turn.ended') add(fold, event.payload, claude);
    }
    if (page.complete) break;
    since = page.events.at(-1)?.seq ?? since;
  }
  return { costUsd: fold.costUsd, usage, turns: fold.turns };
};
