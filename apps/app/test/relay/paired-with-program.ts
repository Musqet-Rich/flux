// A browser that a built fluxd has let in, which made its data folder itself. Not a test itself.
import type { Running } from '../../../fluxd/test/fluxd-program.ts';
import { fluxdAt } from '../../../fluxd/test/fluxd-program.ts';
import { tempFolder } from '../../../fluxd/test/temp-folder.ts';
import { pairingAt } from '../pairing-world.ts';
import type { BegunPairing } from './begun-pairing.ts';
import { begunPairing } from './begun-pairing.ts';
import { linkIn } from './link-in.ts';

export interface PairedWithProgram extends Omit<BegunPairing, 'pairing'> {
  // The data folder of the box.
  folder: string;
  // Starts the fluxd in this file on that folder.
  start: (program: string) => Running;
  // Tells the one that runs to end.
  stop: () => Promise<void>;
}

export const pairedWithProgram = async (
  program: string,
  relay: string,
): Promise<PairedWithProgram> => {
  const [home, folder] = [await tempFolder(), await tempFolder()];
  let running: Running | undefined;
  const start = (file: string): Running => {
    running = fluxdAt(file).atRelay(home, folder, relay);
    return running;
  };
  await start(program).until('data folder');
  const terminal = fluxdAt(program).typed(home, folder, 'fluxd pair');
  const { pairing, shelf, visit } = begunPairing(linkIn(await terminal.until('Ctrl-C')));
  await pairingAt(pairing, 'digits');
  await terminal.until('Are they the same?');
  terminal.child.stdin.write('yes\n');
  await terminal.ended;
  await pairingAt(pairing, 'joined');
  const stop = async (): Promise<void> => {
    running?.child.kill('SIGTERM');
    await running?.ended;
  };
  return { folder, start, stop, shelf, visit };
};
