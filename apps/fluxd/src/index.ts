import { protocolVersion } from '@flux/protocol';
import { homedir } from 'node:os';

import { openBox } from './open-box.ts';
import { openDataFolder } from './open-data-folder.ts';
import { StartError } from './start-error.ts';

// Entry point. There is nothing to run yet: it opens this box, says where its data is, and leaves.
try {
  const folder = openDataFolder(process.env, homedir(), (sentence) => {
    console.error(`fluxd: ${sentence}`);
  });
  const box = await openBox(folder);
  console.log(`fluxd, protocol ${protocolVersion}, data folder ${folder}`);
  box.close();
} catch (error) {
  if (!(error instanceof StartError)) throw error;
  console.error(`fluxd: ${error.message}`);
  process.exitCode = 1;
}
