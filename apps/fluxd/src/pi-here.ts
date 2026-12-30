import { piAgent } from './agent/pi/pi-agent.ts';
import { piModels } from './agent/pi/pi-models.ts';
import { piFolder } from './pi-folder.ts';
import { programHere } from './program-here.ts';
import type { AgentHere } from './session/session-parts.ts';

export interface PiHereOptions {
  // The data folder.
  readonly folder: string;
  readonly path: string | undefined;
  // See `clearStarting`.
  readonly privateFolder: string;
  readonly warn: (sentence: string) => void;
}

// The Pi that the person installed on this box, with what the person set up in it. Flux adds no
// provider and no sign-in to that.
export const piHere = ({
  folder,
  path,
  privateFolder,
  warn,
}: PiHereOptions): AgentHere | undefined =>
  programHere({
    name: 'pi',
    path,
    ownModel: piModels.own,
    agent: (program) =>
      piAgent({
        program,
        histories: piFolder(folder),
        privateFolder,
        log: (text) => {
          warn(`Pi: ${text}`);
        },
      }),
  });
