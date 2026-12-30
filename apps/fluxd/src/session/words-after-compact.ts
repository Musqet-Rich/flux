import type { InstructionsGiven } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import { instructionWords } from './instruction-words.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import { settingOf } from './setting-of.ts';

export interface WordsAfterCompact {
  // What the agent gets right after it compacted, in no more than so many characters. Nothing if there
  // is none, or it does not fit: then it goes with the next message that starts a turn.
  readonly give: (most: number) => string | undefined;
  // That it has them, for the write that says how large its context is now. That comes after `give`.
  readonly entries: (contextCompacted: number) => readonly Draft[];
  // To be called once what came of the compacting is written.
  readonly written: () => void;
}

const { inPart, markOf, given, noteOf, wasRead } = instructionWords;

// The instructions for all agents, for an agent whose context was just compacted (4-session-life, 3.8).
// If fluxd ends before they are noted, the agent has them in its history all the same. Only a text that
// is new to it comes once more with the next message, which does no harm.
export const wordsAfterCompact = (
  { log }: Pick<SessionParts, 'log'>,
  session: SessionLog,
): WordsAfterCompact => {
  // `note`: for the chat, if the text is new to the agent.
  let gave: { readonly change: InstructionsGiven; readonly note: string | null } | undefined;

  // They are noted with a message, by which a crash tells whether they were read. It compacts only
  // what it has read, so that is the one of this turn, or the last that brought some.
  const readWith = (): Pick<InstructionsGiven, 'message' | 'turn'> | undefined => {
    const { turn, instructions: last } = session.state() ?? {};
    const item = session.given().find((one) => one.turn === turn?.id);
    if (turn && item) return { message: item.id, turn: turn.id };
    return last && wasRead(session, last) ? { message: last.message, turn: last.turn } : undefined;
  };

  return {
    give: (most) => {
      gave = undefined;
      const wanted = settingOf(log, { sort: 'instructions' });
      const words = wanted === null ? '' : given(wanted);
      const place = readWith();
      // That they were taken back can wait for the next message.
      if (words !== '' && words.length <= most && place) {
        const now = markOf(wanted);
        const isKnown = session.state()?.instructions?.now === now;
        const note = isKnown ? null : noteOf(wanted);
        gave = { change: { now, before: inPart, ...place }, note };
      }
      return gave && words;
    },
    entries: (contextCompacted) => {
      if (!gave) return [];
      const { change, note } = gave;
      return [
        ...(note === null ? [] : [session.entry('note', { text: note })]),
        session.change({ instructions: { ...change, compacted: contextCompacted, unsure: null } }),
      ];
    },
    written: () => {
      gave = undefined;
    },
  };
};
