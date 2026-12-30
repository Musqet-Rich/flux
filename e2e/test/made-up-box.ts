import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { leaveNothing } from './leave-nothing.ts';

interface Read {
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
  // Every message that an agent has read, in all sessions, and in which folder.
  read: () => Promise<Read[]>;
}

interface Row {
  cwd: string;
  message: { content: string | { text?: string }[] };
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
    read: async () => {
      const files = await readdir(history);
      const texts = await Promise.all(files.map((file) => readFile(join(history, file), 'utf8')));
      return texts
        .flatMap((text) => text.trimEnd().split('\n'))
        .map((line) => {
          const row = JSON.parse(line) as Row;
          const { content } = row.message;
          const text = typeof content === 'string' ? content : (content[0]?.text ?? '');
          return { folder: row.cwd, text };
        });
    },
  };
};
