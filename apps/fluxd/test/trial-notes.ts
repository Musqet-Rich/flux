import { writeFileSync } from 'node:fs';

import { openNotes } from '../src/notes/open-notes.ts';
import { trialMoves } from './trial-moves.ts';
import type { TrialRun } from './trial-run.ts';

// A manager notes something down in its file, in place of what stood there.
const write = (run: TrialRun): void => {
  const { dice, box, now, steps, noted } = run;
  const manager = dice.pick(trialMoves.managers(run));
  const text = `noted-${String(noted.length + 1)}.`;
  writeFileSync(openNotes(box().folder, () => {}).path(manager), text);
  noted.push({ session: manager, at: now(), text });
  steps.push(`${manager} writes ${text}`);
};

export const trialNotes = { write };
