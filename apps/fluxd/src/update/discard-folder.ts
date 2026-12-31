import { mkdtempSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';

// First out of its name, so that one that is cut off never leaves half a version under it.
export const discardFolder = (versions: string, name: string): void => {
  const away = mkdtempSync(join(versions, '.new-'));
  renameSync(join(versions, name), away);
  rmSync(away, { recursive: true, force: true });
};
