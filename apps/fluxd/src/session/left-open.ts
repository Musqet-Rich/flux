import type { LatestTurn, QueueItem } from '@flux/protocol';

import type { SessionLog } from './session-log.ts';
import type { GivenMessage } from './turn-entries.ts';

export interface LeftOpen {
  // The turn that ran, or was being stopped.
  readonly turn: Pick<LatestTurn, 'id' | 'openedBy'> | undefined;
  // The last piece of text the agent wrote in it.
  readonly said: string;
  // The messages the agent was given and no end of a turn has named.
  readonly given: readonly GivenMessage[];
  // Whether an agent has read anything before, so that its history must be there.
  readonly hasHistory: boolean;
}

// What the log says of a session that no agent runs: what a fluxd that is gone did not close. An
// agent can hold several messages, and need not read them in the order they were given. But it
// reads all it holds within a turn, so before a turn of which all is settled, all is settled as well.
export const leftOpen = (log: SessionLog): LeftOpen => {
  const { doing, turn } = log.state() ?? {};
  const isOpen = doing === 'turn' || doing === 'stop';
  const items = new Map<string, QueueItem>(log.given().map((item) => [item.id, item]));
  const settled = new Set<string>();
  const given = new Map<string, GivenMessage>();
  let said = '';
  let hasHistory = false;
  // The turn whose messages are looked at, and whether all of them are settled so far.
  let group: string | undefined;
  let isSettled = false;
  for (const { kind, body } of log.chat()) {
    // What is before it is in no history that the agent has.
    if (kind === 'note' && typeof body.history === 'string') break;
    if (kind === 'turn.ended') {
      for (const id of [...body.read, ...(body.unsure ?? [])]) settled.add(id);
      hasHistory ||= body.read.length > 0;
    } else if (kind === 'msg.agent' && body.turn === turn?.id) {
      said ||= body.text;
    } else if (kind === 'msg.user') {
      const { id, from: _from, turn: of, ...message } = body;
      if (of !== group) {
        if (isSettled && hasHistory) break;
        group = of;
        isSettled = true;
      }
      isSettled &&= settled.has(id);
      const item = items.get(id);
      if (!item || settled.has(id) || given.has(id)) continue;
      if (item.onlyToKnow === true) {
        // It went in front of the one that opened the turn, which came right after it.
        const opened = [...given.values()].at(-1);
        if (opened?.item.turn !== of) continue;
        const toKnow = [{ item, message }, ...(opened.toKnow ?? [])];
        given.set(opened.item.id, { ...opened, toKnow });
        continue;
      }
      // Whether it got as far as the agent nobody knows, so its history has to say.
      given.set(id, { item, message, sent: true, saidRead: false });
    }
  }
  return {
    turn: isOpen && turn ? { id: turn.id, openedBy: turn.openedBy } : undefined,
    said,
    given: [...given.values()].toReversed(),
    hasHistory,
  };
};
