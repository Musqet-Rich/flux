import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';

export interface KeptInstructions {
  // What is in the field.
  text: string;
  // What was in force when it was typed, or what was saved from here since.
  over: string | null;
  // What was in force before that was saved: it still is if the saving failed.
  before: string | null;
}

// The text of the instructions for all agents that is being written on this page. It outlives the
// window it is written in, and what someone else saves meanwhile.
export interface InstructionsDraft {
  // `null`: nothing is, and the field has what is in force.
  kept: Watched<KeptInstructions | null>;
  // `now` is what is in force.
  type: (text: string, now: string | null) => void;
  // To be called when the text in the field is sent off.
  sent: (saved: string | null, now: string | null) => void;
  drop: () => void;
}

export const instructionsDraft = (): InstructionsDraft => {
  const kept = watched<KeptInstructions | null>(null);
  return {
    kept,
    type: (text, now) => {
      kept.set({ over: now, before: now, ...kept.now(), text });
    },
    sent: (saved, now) => {
      kept.set({ text: kept.now()?.text ?? '', over: saved, before: now });
    },
    drop: () => {
      kept.set(null);
    },
  };
};
