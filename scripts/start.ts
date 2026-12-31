import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

// `pnpm start`: the built relay, which serves the built app, and the built fluxd, on this machine
// only, until Ctrl-C (docs/try-it.md). fluxd is always sent to the relay started here, as without
// FLUXD_RELAY it would go to the public one, and also if the setting `relays` names another.

const root = join(import.meta.dirname, '..');
const built = {
  relay: join(root, 'apps/relay/dist/relay.mjs'),
  fluxd: join(root, 'apps/fluxd/dist/fluxd.mjs'),
  app: join(root, 'apps/app/dist/index.html'),
};

// V2 marks what its sessions start by variables of its own, and would end fluxd and its agents
// together with the session in which this was typed. FLUX_DATA_DIR stays: by that one fluxd knows
// V2's folder, and refuses it.
const env = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) => !name.startsWith('FLUX_') || name === 'FLUX_DATA_DIR',
  ),
);

const running: ChildProcess[] = [];
// One Ctrl-C comes twice, from the terminal and from pnpm. Only a later one is a second one.
const sameKey = 1000;
let toldAt = 0;
const told = Promise.withResolvers<null>();
let isTold = false;
const stop = (): void => {
  if (isTold) {
    if (Date.now() - toldAt > sameKey) for (const child of running) child.kill('SIGKILL');
    return;
  }
  isTold = true;
  toldAt = Date.now();
  told.resolve(null);
};
process.on('SIGINT', stop).on('SIGTERM', stop).on('SIGHUP', stop);
// A closed terminal window can take no more text. What runs has to be ended all the same.
for (const out of [process.stdout, process.stderr]) out.on('error', () => {});

interface Part {
  // What it says when it has started. Nothing if it ends without that, or if this is told to stop.
  started: Promise<string | null>;
  gone: Promise<unknown>;
  end: () => Promise<void>;
}

// Ends this program when the script is gone, also if that was killed and could end nothing itself:
// then what it reads from here is over.
const endWithScript = (child: ChildProcess): void => {
  const line = 'read -r _; kill -TERM "$1" 2> /dev/null';
  const guard = spawn('/bin/sh', ['-c', line, 'sh', String(child.pid)], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  child.once('exit', () => {
    guard.kill('SIGKILL');
  });
};

// In a process group of its own, so that Ctrl-C reaches this script only, which then ends one after
// the other.
const start = (program: string, more: NodeJS.ProcessEnv, sign: RegExp): Part => {
  const child = spawn(process.execPath, [program], {
    env: { ...env, ...more },
    detached: true,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  running.push(child);
  endWithScript(child);
  const gone = once(child, 'exit');
  const said = Promise.withResolvers<string>();
  createInterface({ input: child.stdout }).on('line', (line) => {
    console.log(line);
    const found = sign.exec(line)?.[1];
    if (found !== undefined) said.resolve(found);
  });
  const end = async (): Promise<void> => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGTERM');
    await gone;
  };
  return {
    started: Promise.race([said.promise, gone.then(() => null), told.promise]),
    gone,
    end,
  };
};

const welcome = (address: string): string => `
Flux V3 is running at ${address}

  To let a browser in, type this in a second terminal window, in this folder:
      corepack pnpm fluxd pair
  To stop, press Ctrl-C here.
`;

// Until one of the two ends or this is told to stop. Gives whether it was told.
const runBoth = async (address: string): Promise<boolean> => {
  const fluxd = start(
    built.fluxd,
    { FLUXD_RELAY: address, FLUXD_RELAY_ONLY: '1' },
    /data folder (.+)$/u,
  );
  try {
    if ((await fluxd.started) === null) return isTold;
    console.log(welcome(address));
    await Promise.race([told.promise, fluxd.gone, relay.gone]);
    console.log(isTold ? '\nStopping.' : '\nOne of the two has ended, so the other is stopped.');
    return isTold;
  } finally {
    await fluxd.end();
  }
};

// V2 ends what its sessions have started when one is archived.
if ((process.env['FLUX_SESSION'] ?? '') !== '') {
  console.error(
    'This is a session of V2, which would end Flux together with itself. Use a normal terminal window.',
  );
  process.exit(1);
}
const missing = Object.values(built).some((file) => !existsSync(file));
if (missing) {
  console.error('Flux is not built yet. Run `corepack pnpm run build` first.');
  process.exit(1);
}
const relay = start(built.relay, { FLUX3_APP_DIR: '' }, /listening on (http:\S+)$/u);
const address = await relay.started;
const isFine = address === null ? isTold : await runBoth(address);
await relay.end();
if (isFine) console.log('Stopped.');
process.exitCode = isFine ? 0 : 1;
