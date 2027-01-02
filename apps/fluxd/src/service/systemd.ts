import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { StartError } from '../start-error.ts';
import { type Answer, askSystemd } from './ask-systemd.ts';
import { isSameFile } from './is-same-file.ts';
import { lingering } from './lingering.ts';
import type { ServiceManager, ServiceState } from './service-manager.ts';
import type { SystemdPrograms } from './systemd-programs.ts';
import { unitFile } from './unit-file.ts';

const { unit } = unitFile;

const asked = ['ActiveState', 'MainPID', 'FragmentPath', 'ExecMainCode', 'ExecMainStatus'] as const;

const linesOf = (text: string): Partial<Record<string, string>> =>
  Object.fromEntries(
    text.split('\n').map((line) => {
      const [name = '', ...value] = line.split('=');
      return [name, value.join('=')];
    }),
  );

// As the number of `waitid` has it: 1 is that it ended by itself.
const lastExitOf = (code: string | undefined, status = ''): string | undefined => {
  if (code === undefined || code === '' || code === '0') return undefined;
  return code === '1' ? status : `signal ${status}`;
};

// One that was stopped, or never started, is there only as a file.
const read = (text: string): ServiceState | undefined => {
  const all = linesOf(text);
  const { ActiveState: state, MainPID: pid = '0', FragmentPath: path = '' } = all;
  if (state === undefined || state === 'inactive' || state === 'failed') return undefined;
  const lastExit = lastExitOf(all['ExecMainCode'], all['ExecMainStatus']);
  return {
    state,
    ...(pid !== '0' && { pid: Number(pid) }),
    ...(path !== '' && { path }),
    ...(lastExit !== undefined && { lastExit }),
  };
};

const pause = 200;
// More than the 30 seconds that the service has to end.
const patience = 45_000;

// What systemd does with the service, each in one question that it has to take.
const asker = (uid: number, systemctl: string) => {
  const run = askSystemd(uid);
  const ask = (...args: readonly string[]): Answer => run(systemctl, '--user', ...args);
  return {
    run,
    ask,
    show: (): string => {
      const { ok, out, error } = ask('show', unit, `--property=${asked.join(',')}`);
      if (ok) return out;
      throw new StartError(
        `systemd does not answer for this user (${error}), so nothing was done. That is so in a shell of su or sudo, for one. Log in as this user itself, with ssh if need be, and type it again.`,
      );
    },
    must: (...args: readonly string[]): void => {
      const { ok, error } = ask(...args);
      if (ok) return;
      throw new StartError(
        `systemd did not take the service (${error}), so fluxd does not run as one now. To try again: fluxd service install`,
      );
    },
  };
};

// systemd, for the service of this user only.
export const systemd = (uid: number, { systemctl, loginctl }: SystemdPrograms): ServiceManager => {
  const { run, ask, show, must } = asker(uid, systemctl);
  const { allow, ...sentences } = lingering(run, loginctl, String(uid));
  const state = (): ServiceState | undefined => read(show());
  const untilGone = async (until: number): Promise<boolean> => {
    if (state() === undefined) return true;
    if (Date.now() > until) return false;
    await delay(pause);
    return untilGone(until);
  };

  return {
    name: 'systemd',
    service: unit,
    toEnd: `systemctl --user stop ${unit}`,
    file: unitFile,
    state,
    // oxlint-disable-next-line require-await -- as that of launchd, which has to try again
    start: async (file) => {
      must('daemon-reload');
      const { FragmentPath: found = '' } = linesOf(show());
      if (found === '' || !isSameFile(found, file)) {
        throw new StartError(
          `systemd does not look for services of this user in ${dirname(file)}, so fluxd does not run as one now. Either it has another XDG_CONFIG_HOME, or HOME is not that of this user here.`,
        );
      }
      must('enable', unit);
      must('start', unit);
      allow();
    },
    stop: async () => {
      const { error } = ask('stop', '--no-block', unit);
      if (await untilGone(Date.now() + patience)) return;
      throw new StartError(`systemd did not end the service (${error}).`);
    },
    forget: (file) => {
      // What `enable` made.
      rmSync(join(dirname(file), 'default.target.wants', unit), { force: true });
      ask('daemon-reload');
    },
    ...sentences,
  };
};
