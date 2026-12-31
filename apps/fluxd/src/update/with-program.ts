import type { ProgramNow } from './look-at-program.ts';
import { lookAtProgram } from './look-at-program.ts';
import type { NotPlaced } from './not-placed.ts';
import { notPlaced } from './not-placed.ts';
import { programLock } from './program-lock.ts';
import { startOfProcess } from './start-of-process.ts';

// Does something with the installed program while nobody else changes it, and gives what came of it. It is
// looked at before anything is written there, and once more when nobody else can write.
export const withProgram = async <Done extends { readonly ok: true }>(
  program: string,
  act: (now: ProgramNow) => Promise<Done | NotPlaced>,
): Promise<Done | NotPlaced> => {
  try {
    const seen = lookAtProgram(program);
    if (!seen.ok) return seen;
    if (startOfProcess(process.pid) === undefined) {
      return notPlaced.notUsable(
        'The program "ps" does not work on this box, and an update needs it. Nothing was changed.',
      );
    }
    const release = programLock(program);
    if (release === undefined) return notPlaced.underWay;
    try {
      const now = lookAtProgram(program);
      return now.ok ? await act(now) : now;
    } finally {
      release();
    }
  } catch (error) {
    return notPlaced.ofError(error);
  }
};
