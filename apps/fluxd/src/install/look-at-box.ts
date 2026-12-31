import { existsSync, readdirSync, realpathSync } from 'node:fs';

import { moveMark } from '../aside/move-mark.ts';
import { whatStays } from '../aside/what-stays.ts';
import { dataFolder } from '../data-folder.ts';
import { errorCode } from '../error-code.ts';
import { refuseForeign } from '../refuse-foreign.ts';
import { refuseOthers } from '../refuse-others.ts';
import { StartError } from '../start-error.ts';
import { type Unsaved, unsavedWork } from './unsaved-work.ts';
import { type NotKept, whyNotKept } from './why-not-kept.ts';

export interface BoxThere {
  // The data folder, by its real path if it is there.
  readonly folder: string;
  // Whether a box is in it, also one that was being moved.
  readonly isBox: boolean;
  // What is in it, by name.
  readonly names: readonly string[];
  readonly unsaved: readonly Unsaved[];
  // Why this fluxd cannot go on with that box.
  readonly whyNotKept?: NotKept;
}

interface Looking {
  readonly env: NodeJS.ProcessEnv;
  readonly home: string;
  readonly print: (line: string) => void;
}

const lookIn = async (folder: string, { env, print }: Looking): Promise<BoxThere> => {
  refuseForeign(folder);
  // While a move is under way there may be nothing else in it any more.
  if (moveMark.read(folder) === undefined) refuseOthers(folder, false);
  const isBox = whatStays.hasBox(folder) || moveMark.isThere(folder);
  const why = isBox ? whyNotKept(folder) : undefined;
  return {
    folder,
    isBox,
    names: readdirSync(folder)
      .filter((name) => !whatStays.isOfTheSystem(name))
      .toSorted(),
    unsaved: await unsavedWork(folder, env, print),
    ...(why !== undefined && { whyNotKept: why }),
  };
};

// What is in the data folder that the installed fluxd will have. Changes nothing, and refuses if that
// folder is none for fluxd.
export const lookAtBox = async (at: Looking): Promise<BoxThere> => {
  const { env, home } = at;
  const asked = dataFolder(env, home);
  if (!existsSync(asked)) return { folder: asked, isBox: false, names: [], unsaved: [] };
  try {
    return await lookIn(realpathSync.native(asked), at);
  } catch (error) {
    const code = errorCode(error);
    if (code === undefined) throw error;
    throw new StartError(`the data folder ${asked} cannot be used: ${code}`);
  }
};
