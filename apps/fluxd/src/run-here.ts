import { protocolVersion } from '@flux/protocol';
import { homedir } from 'node:os';

import { agentsHere } from './agents-here.ts';
import { computerName } from './computer-name.ts';
import { type BoxOptions, startBox } from './start-box.ts';
import { markNext } from './update/mark-next.ts';
import { updateHere } from './update/update-here.ts';

// In milliseconds.
const longestEnd = 60_000;

export interface HereToRun extends Pick<BoxOptions, 'warn' | 'fault'> {
  readonly isService: boolean;
  // For a test only.
  readonly update?: typeof updateHere;
}

// Runs this box until it is told to stop, by a signal or by an update.
export const runHere = async ({
  warn,
  fault,
  isService,
  update = updateHere,
}: HereToRun): Promise<void> => {
  const told = Promise.withResolvers<'signal' | 'update'>();
  const stop = (): void => {
    told.resolve('signal');
  };
  process.once('SIGINT', stop).once('SIGTERM', stop);
  const { env } = process;
  const box = await startBox({
    env,
    home: homedir(),
    name: computerName,
    warn,
    fault,
    // With the environment that `startBox` has cleaned.
    runs: (folder, cleaned) => agentsHere({ folder, env: cleaned, warn }),
    update: update({
      env,
      isService,
      restart: () => {
        told.resolve('update');
      },
    }),
  });
  console.log(`fluxd, protocol ${protocolVersion}, data folder ${box.folder}`);
  if ((await told.promise) === 'signal') {
    markNext(box.folder);
  } else {
    console.log('fluxd ends, so that its service starts the new version.');
    // Whoever sends a signal can kill it if it hangs. Here nobody would, and the box would stay away.
    setTimeout(() => {
      process.exit();
    }, longestEnd).unref();
  }
  await box.close();
};
