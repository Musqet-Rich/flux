import { privateFolder } from './agent/claude/private-folder.ts';
import { errorCode } from './error-code.ts';
import { StartError } from './start-error.ts';

// The folder of the data folder with what Claude is being started with, emptied. What an earlier
// fluxd left in it can hold a password.
export const clearStarting = async (folder: string): Promise<string> => {
  try {
    return await privateFolder(folder);
  } catch (error) {
    throw new StartError(
      `the folder ${folder}/starting cannot be emptied: ${errorCode(error) ?? 'unknown error'}`,
    );
  }
};
