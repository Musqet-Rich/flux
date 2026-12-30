import type { InstructionsGiven } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { standingWords } from './standing-words.ts';
import { whatHolds } from './what-holds.ts';

export interface WordsAfterCompact {
  // What the agent gets right after it compacted, in no more than so many characters. What does not
  // fit goes with the next message that starts a turn. Nothing if that is all, or there is none.
  readonly give: (most: number) => string | undefined;
  // That it has them, for the write that says how large its context is now. That comes after `give`.
  readonly entries: (contextCompacted: number) => readonly Draft[];
  // To be called once what came of the compacting is written.
  readonly written: () => void;
}

const { lastOf, wasRead, afterCompact } = standingWords;
const between = '\n\n';

// What holds for an agent whose context was just compacted (4-session-life, 3.8). If fluxd ends before
// it is noted, the agent has it in its history all the same. It comes once more with the next message,
// which does no harm.
export const wordsAfterCompact = (
  parts: Pick<SessionParts, 'log' | 'notes'>,
  session: SessionLog,
): WordsAfterCompact => {
  let gave: ReturnType<typeof afterCompact>['entries'][] = [];

  // It compacts only what it has read, so that is the message of this turn, or the last that brought
  // some.
  const readWith = (): Pick<InstructionsGiven, 'message' | 'turn'> | undefined => {
    const { turn } = session.state() ?? {};
    const item = session.given().find((one) => one.turn === turn?.id);
    if (turn && item) return { message: item.id, turn: turn.id };
    const last = [lastOf(session, 'card'), lastOf(session, 'instructions')].find(
      (one) => one !== null && wasRead(session, one),
    );
    return last ? { message: last.message, turn: last.turn } : undefined;
  };

  return {
    give: (most) => {
      gave = [];
      const place = readWith();
      let words: string | undefined;
      for (const one of place ? whatHolds(parts, session) : []) {
        // That something was taken back can wait for the next message.
        if (!place || one.text === null) continue;
        const { words: more, entries } = afterCompact(session, one, place);
        const longer = words === undefined ? more : `${words}${between}${more}`;
        if (longer.length > most) continue;
        words = longer;
        gave.push(entries);
      }
      return words;
    },
    entries: (contextCompacted) => gave.flatMap((entriesOf) => entriesOf(contextCompacted)),
    written: () => {
      gave = [];
    },
  };
};
