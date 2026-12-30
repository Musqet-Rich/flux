import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { AgentStart } from '../agent.ts';
import { type JsonProcess, jsonProcess } from '../json-process.ts';
import { fluxToolsFile } from './flux-tools-file.ts';
import { folderOfHistory } from './folder-of-history.ts';
import type { PiFiles } from './pi-files.ts';

export interface StartPi {
  readonly program: string;
  readonly start: AgentStart;
  readonly files: PiFiles;
  // See `privateFolder`.
  readonly privateFolder: string;
  readonly onMessage: (message: Readonly<Record<string, unknown>>) => void;
  readonly log: (text: string) => void;
}

interface GivenFile {
  readonly args: readonly string[];
  readonly remove: () => Promise<void>;
}

// For this one start only: nothing is put where Pi would look by itself.
const toolsFor = async ({ tools }: AgentStart, inside: string): Promise<GivenFile> => {
  if (!tools) return { args: [], remove: () => Promise.resolve() };
  const folder = await mkdtemp(join(inside, 'start-'));
  const remove = (): Promise<void> => rm(folder, { recursive: true, force: true });
  const path = join(folder, 'flux-tools.mjs');
  try {
    await writeFile(path, fluxToolsFile.text(tools.list), { mode: 0o600 });
  } catch (error) {
    await remove();
    throw error;
  }
  return { args: ['--extension', path], remove };
};

const isSameFolder = async (one: string, other: string): Promise<boolean> => {
  const [a, b] = await Promise.all([one, other].map((path) => realpath(path).catch(() => path)));
  return a === b;
};

// Pi finds a session by its id only from the folder that it began in, and begins an empty one with the
// same id from any other. So it is always told which file, and to copy it for another folder. The copy
// gets an id of Pi's own: with the same one Pi would not start in a folder that the session was in before.
const historyArgs = async (
  { folder, session }: AgentStart,
  { newest }: PiFiles,
): Promise<readonly string[]> => {
  const path = await newest();
  if (path === undefined) return ['--session-id', session];
  const before = await folderOfHistory(path);
  return before !== undefined && (await isSameFolder(before, folder))
    ? ['--session', path]
    : ['--fork', path];
};

// The one place that starts Pi. Its settings, sign-ins, extensions and skills are those of the person,
// and it asks its own question about what a repo brings. Nothing of that is read or changed here. The
// model is no option, as Pi ends at once for one it does not know.
export const startPi = async ({
  program,
  start,
  files,
  privateFolder,
  onMessage,
  log,
}: StartPi): Promise<JsonProcess> => {
  files.make();
  const history = await historyArgs(start, files);
  const tools = await toolsFor(start, privateFolder);
  const process = jsonProcess({
    program,
    args: ['--mode', 'rpc', '--session-dir', files.histories, ...history, ...tools.args],
    folder: start.folder,
    // Its word that there is a new version would be for a person at a terminal.
    env: { ...start.env, PI_SKIP_VERSION_CHECK: '1' },
    onMessage,
    log,
  });
  // Not before: an extension that the person has can make Pi load all of them anew.
  void process.gone.then(tools.remove);
  return process;
};
