import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import type { AgentCheck, AgentSession, AgentStart } from '../agent.ts';
import { AgentRefusedError } from '../agent-refused-error.ts';
import { type CheckFolder, checkFolder } from '../check-folder.ts';
import { askProgram } from '../ask-program.ts';
import { tryOut } from '../try-out.ts';
import { piModels } from './pi-models.ts';
import { testedVersions } from './tested-versions.ts';

export interface CheckPi {
  readonly program: string;
  readonly privateFolder: string;
  readonly env: AgentStart['env'];
  // Its histories go into the folder given.
  readonly start: (start: AgentStart, histories: string) => Promise<AgentSession>;
  readonly withinMs: number;
  readonly log: (text: string) => void;
  // Gives it up at once.
  readonly signal: AbortSignal;
}

// What can be asked without a model. That it is ready already took its state and its models.
const askAll = async (session: AgentSession): Promise<void> => {
  // Asks for its queue, and nothing runs that could be ended.
  await session.stop();
  await session.takeUsage();
};

// As nobody: in folders of its own, with no sign-in, no settings and nothing of the person in them.
const startOf = (folder: string, path: string): AgentStart => ({
  session: randomUUID(),
  folder,
  model: piModels.own,
  permission: 'allow-all',
  agreed: { beside: [] },
  env: {
    PATH: path,
    HOME: folder,
    TMPDIR: folder,
    PI_CODING_AGENT_DIR: join(folder, 'agent'),
    // Pi's own switch for "contact nobody".
    PI_OFFLINE: '1',
  },
  onEvent: () => {},
});

const noVersion = (program: string, ended: boolean): string => {
  if (!existsSync(program)) return 'Pi is not where it was when fluxd started.';
  return ended
    ? 'The `pi` that was found on this box is another program, not Pi.'
    : 'Pi was found on this box, but it does not start.';
};

// The apps show it, and every box keeps it. So of Pi's own words it has one line, and no path or address,
// which can name the person or the computer.
const shownWords = (words: string): string =>
  (words.split(/[\r\n]/u)[0] ?? '')
    .replaceAll(/(?:[a-z][\w+.-]*:\/)?~?\/\S*/giu, '…')
    .slice(0, 200);

// Whether the installed program does what Flux needs, found by asking it for that.
export const checkPi = async (check: CheckPi): Promise<AgentCheck> => {
  const { program, privateFolder, signal, log } = check;
  const path = check.env['PATH'] ?? '';
  let folder: CheckFolder | undefined;
  let version: string | undefined;
  try {
    folder = await checkFolder(privateFolder, log);
    const start = startOf(folder.path, path);
    const { output, ended } = await askProgram(program, ['--version'], {
      env: start.env,
      withinMs: 10_000,
      signal,
    });
    version = /^(\d+\.\d+\.\d+)\S*\s*$/u.exec(output)?.[1];
    if (version === undefined) {
      return { usable: false, reason: noVersion(program, ended), where: program };
    }
    await tryOut(await check.start(start, join(folder.path, 'histories')), askAll, check);
    // Its models are those of the person's own sign-ins, so here there are none to tell of.
    const offers = { version, models: [] };
    return { usable: true, version, tested: testedVersions.include(version), offers };
  } catch (error) {
    const what = error instanceof AgentRefusedError ? `: ${shownWords(error.message)}` : '';
    const name = version === undefined ? 'Pi' : `Pi ${version}`;
    return {
      usable: false,
      reason: `${name} does not do all that Flux needs${what}.`,
      where: program,
    };
  } finally {
    await folder?.remove();
  }
};
