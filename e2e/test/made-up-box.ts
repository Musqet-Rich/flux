import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { basename, delimiter, join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { leaveNothing } from './leave-nothing.ts';

interface Read {
  // By the id that the agent knows its session by.
  session: string;
  folder: string;
  text: string;
}

export interface MadeUpBox {
  // All that fluxd and its agent are given of the environment.
  env: Record<string, string>;
  // Gone after the test, with all that is in it.
  folder: string;
  // Of a project of the person.
  project: string;
  // Signs in to another account on this box, as a person does in a terminal.
  signIn: (email: string) => Promise<void>;
  // Has the agent go on with what it was told to `note`.
  letGo: () => Promise<void>;
  // Every message that an agent has read, in all sessions, and in which folder.
  read: () => Promise<Read[]>;
}

interface Row {
  cwd: string;
  message: { content: string | { type?: string; text?: string }[] };
}

const script = fileURLToPath(new URL('scripted-claude.ts', import.meta.url));
// Stand in for the real agents, so that none of them is found further on.
const noAgents = fileURLToPath(new URL('../../apps/fluxd/test/no-agents', import.meta.url));

// The stand-ins lie in this repo, which may well be in the home of whoever runs this.
const knowsRealHome = (env: Record<string, string>): boolean =>
  Object.values(env)
    .flatMap((value) => value.split(delimiter))
    .some((part) => part !== noAgents && part.includes(homedir()));

// A home and a data folder that are gone after the test, and a PATH on which the scripted agent is
// the first `claude`. Nothing of whoever runs this is handed on, so the real one cannot be found.
export const madeUpBox = async (t: TestContext, relay: string): Promise<MadeUpBox> => {
  const folder = await realpath(await mkdtemp(join(tmpdir(), 'flux3-path-')));
  leaveNothing.onDisk(folder);
  t.after(() => rm(folder, { recursive: true, force: true, maxRetries: 5 }));
  const [home, programs] = [join(folder, 'home'), join(folder, 'programs')];
  const project = join(home, 'project');
  await mkdir(project, { recursive: true });
  await mkdir(programs);
  const claude = `#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`;
  await writeFile(join(programs, 'claude'), claude, { mode: 0o755 });
  const history = join(home, '.claude', 'projects', 'made-up');
  const env = {
    HOME: home,
    PATH: [programs, noAgents, '/usr/bin', '/bin', '/usr/sbin', '/sbin'].join(delimiter),
    TMPDIR: tmpdir(),
    FLUXD_DATA: join(folder, 'data'),
    FLUXD_RELAY: relay,
  };
  assert.ok(!knowsRealHome(env), 'it knows the real home');
  return {
    folder,
    project,
    env,
    letGo: () => writeFile(join(home, '.claude', 'made-up-go'), ''),
    signIn: (email) => writeFile(join(home, '.claude', 'made-up-sign-in'), email),
    read: async () => {
      const files = await readdir(history);
      const all = await Promise.all(
        files.map(async (file) => {
          const lines = (await readFile(join(history, file), 'utf8')).trimEnd().split('\n');
          return lines.map((line) => ({
            session: basename(file, '.jsonl'),
            row: JSON.parse(line) as Row,
          }));
        }),
      );
      return all.flat().flatMap(({ session, row: { cwd, message } }) => {
        const [first] =
          typeof message.content === 'string' ? [{ text: message.content }] : message.content;
        // What a tool said is there too, and is no message.
        return first?.type === 'tool_result'
          ? []
          : { session, folder: cwd, text: first?.text ?? '' };
      });
    },
  };
};
