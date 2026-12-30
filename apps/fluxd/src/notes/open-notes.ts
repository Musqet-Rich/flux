import { mkdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';

export interface Notes {
  // Where a manager keeps its notes (6-director, 3.1). The agent makes the file, and fluxd never does.
  readonly path: (session: string) => string;
  // Of a session that is about to be erased. Rejects if they cannot be deleted.
  readonly forget: (session: string) => Promise<void>;
}

// The notes of the managers of a box, a file for each, in the data folder. So they outlive a cleared
// context and a worktree, and get into no commit. Any agent of this box can read and change them.
export const openNotes = (data: string): Notes => {
  const folder = join(data, 'notes');
  const path = (session: string): string => join(folder, `${session}.md`);
  try {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
  } catch {
    // Nothing of fluxd needs it, and an agent that cannot write there says so.
  }
  return {
    path,
    // An agent may have made a folder of that name.
    forget: (session) => rm(path(session), { recursive: true, force: true }),
  };
};
