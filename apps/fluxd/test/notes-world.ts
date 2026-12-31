import { writeFileSync } from 'node:fs';

import { givingWorld, type GivingWorld } from './giving-world.ts';
import type { BoxOptions } from './start-box.ts';

export interface NotesWorld extends GivingWorld {
  // As its agent does it.
  readonly note: (text: string, session?: string) => void;
  // The operator sends one, and its turn is over.
  readonly turn: (session?: string) => Promise<void>;
  // Every version that the log has of them.
  readonly kept: (session?: string) => string[];
}

// The Lead is looked at, unless another is named.
export const notesWorld = async (options: BoxOptions = {}): Promise<NotesWorld> => {
  const one = await givingWorld({}, options);
  const { box, lead } = one;
  const file = (session: string): string => `${box().folder}/notes/${session}.md`;
  return {
    ...one,
    note: (text, session = lead) => {
      writeFileSync(file(session), text);
    },
    turn: async (session = lead) => {
      const before = box().bodies('turn.ended', session).length;
      box().send(session, 'go on');
      await box().turns(session, before + 1);
      one.pass(0);
    },
    kept: (session = lead) =>
      box()
        .bodies('notes', session)
        .map(({ text }) => text),
  };
};
