import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { noAgents } from './fake-program.ts';
import { type KeptAlive, keptAlive } from './kept-alive.ts';
import { releasedFluxd } from './released-fluxd.ts';
import type { OnFinished } from './temp-folder.ts';
import { updatableFluxd } from './updatable-fluxd.ts';

const script = fileURLToPath(new URL('../../../e2e/test/scripted-claude.ts', import.meta.url));

export const [oldVersion, nextVersion] = ['3.0.0-rc.2', '3.0.0-rc.3'] as const;

export interface ServiceToUpdate {
  // All that it and its agent have of the environment.
  readonly env: Readonly<Record<'HOME' | 'PATH' | 'FLUXD_DATA' | 'FLUXD_RELAY', string>>;
  readonly starter: string;
  // Starts it, and keeps it alive until the test is over. It takes commands from then on.
  readonly start: () => Promise<KeptAlive>;
  // Which version is in force, and which was before.
  readonly inForce: () => string;
  // Ends the command that the agent runs.
  readonly letGo: () => void;
  // All that the agent has read, in order, as it keeps it itself.
  readonly read: () => string[];
}

// A built fluxd as its service runs it, but without launchd, at this relay. A later version is published at a
// stand-in for GitHub, and its agent is the scripted one of `e2e/`, a program of its own. Its data folder is
// there and empty.
export const serviceToUpdate = async (
  relay: string,
  onFinished?: OnFinished,
): Promise<ServiceToUpdate> => {
  const fluxd = await updatableFluxd(onFinished);
  const { installed, github, versions } = fluxd;
  const { home, starter } = installed;
  const program = await releasedFluxd(github, onFinished);
  installed.script(join(versions, oldVersion, 'fluxd.mjs'), program(oldVersion));
  fluxd.publish(nextVersion, { program: program(nextVersion) });
  const bin = join(home, 'bin');
  const claude = `#!/bin/sh\nexec '${process.execPath}' '${script}' "$@"\n`;
  installed.script(join(bin, 'claude'), claude);
  const env = {
    HOME: home,
    PATH: [bin, noAgents, '/usr/bin', '/bin'].join(delimiter),
    FLUXD_DATA: join(home, 'data'),
    FLUXD_RELAY: relay,
  };
  mkdirSync(env.FLUXD_DATA, { mode: 0o700 });
  const ofAgent = join(home, '.claude');
  return {
    env,
    starter,
    start: async () => {
      const service = keptAlive(starter, ['service', 'run'], env, onFinished);
      await service.until('data folder');
      return service;
    },
    inForce: fluxd.inForce,
    letGo: () => {
      writeFileSync(join(ofAgent, 'made-up-go'), '');
    },
    read: () => {
      const folder = join(ofAgent, 'projects', 'made-up');
      return readdirSync(folder)
        .flatMap((name) => readFileSync(join(folder, name), 'utf8').trimEnd().split('\n'))
        .map((line) => (JSON.parse(line) as { message: { content: string } }).message.content);
    },
  };
};
