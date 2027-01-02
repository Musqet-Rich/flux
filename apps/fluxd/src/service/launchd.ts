import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

import { StartError } from '../start-error.ts';
import { serviceFile } from './service-file.ts';
import type { ServiceManager, ServiceState } from './service-manager.ts';

// macOS promises nothing about this text, so whatever is not found in it is left out. What belongs to
// the service itself is one step in.
const read = (text: string): ServiceState => {
  const valueOf = (name: string): string | undefined =>
    new RegExp(`^\\t${name} = (.+)$`, 'mu').exec(text)?.[1];
  const [state, pid, path] = [valueOf('state'), valueOf('pid'), valueOf('path')];
  const lastExit = valueOf('last exit code');
  return {
    ...(state !== undefined && { state }),
    ...(pid !== undefined && { pid: Number(pid) }),
    ...(path !== undefined && { path }),
    ...(lastExit !== undefined && { lastExit }),
  };
};

const pause = 200;
// More than the 30 seconds that the service has to end.
const patience = 45_000;

// Right after a stop it may refuse for a moment.
const tries = 6;

// launchd, for the service of this user only. `program` is another one in tests, always.
export const launchd = (uid: number, program: string, betweenTries = 1000): ServiceManager => {
  const domain = `gui/${String(uid)}`;
  const service = `${domain}/${serviceFile.label}`;
  const ask = (...args: readonly string[]): { ok: boolean; out: string; error: string } => {
    const { status, stdout, stderr, error } = spawnSync(program, args, { encoding: 'utf8' });
    if (error) throw new StartError(`${program} could not be started, so nothing was done.`);
    return { ok: status === 0, out: stdout, error: stderr.trim() };
  };
  const state = (): ServiceState | undefined => {
    const { ok, out } = ask('print', service);
    return ok ? read(out) : undefined;
  };
  const untilGone = async (until: number): Promise<boolean> => {
    if (state() === undefined) return true;
    if (Date.now() > until) return false;
    await delay(pause);
    return untilGone(until);
  };
  return {
    name: 'launchd',
    toEnd: `launchctl bootout ${service}`,
    file: serviceFile,
    starts: () => 'It starts when you log in, and again if it ends.',
    state,
    service,
    start: async (file) => {
      // Somebody may have switched it off, which launchd remembers also over a removal.
      ask('enable', service);
      const start = async (left: number): Promise<void> => {
        const { ok, error } = ask('bootstrap', domain, file);
        if (ok) return;
        if (left === 0) {
          throw new StartError(
            `launchd did not take the service (${error}), so fluxd does not run as one now. Its file is there, so it starts when you log in the next time at the screen of this Mac. To try again: fluxd service install`,
          );
        }
        await delay(betweenTries);
        await start(left - 1);
      };
      await start(tries - 1);
    },
    stop: async () => {
      // It may say that this is still under way, so what counts is that the service goes.
      const { error } = ask('bootout', service);
      if (await untilGone(Date.now() + patience)) return;
      throw new StartError(`launchd did not end the service (${error}).`);
    },
  };
};
