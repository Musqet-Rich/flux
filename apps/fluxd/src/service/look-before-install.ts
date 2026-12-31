import { isAbsolute } from 'node:path';

import { holdFolder } from '../hold-folder.ts';
import { openDataFolder } from '../open-data-folder.ts';
import { StartError } from '../start-error.ts';
import type { AtService } from './at-service.ts';
import { type OwnService, ownService } from './own-service.ts';
import type { ServiceSettings } from './service-file.ts';
import { type ServicePath, servicePath } from './service-path.ts';

const reposOf = (env: NodeJS.ProcessEnv): Record<string, string> => {
  const repos = env['FLUXD_REPOS'] ?? '';
  if (repos === '') return {};
  if (isAbsolute(repos)) return { FLUXD_REPOS: repos };
  throw new StartError('FLUXD_REPOS is not a whole path. Set it to one, or leave it out.');
};

// What the service has and this terminal does not set. Without it a box would be left for a new and empty
// one, only because somebody typed the command in another window.
const keptFrom = (env: NodeJS.ProcessEnv, { settings }: OwnService): Record<string, string> =>
  Object.fromEntries(
    ['FLUXD_DATA', 'FLUXD_REPOS'].flatMap((name) => {
      const had = settings?.env[name];
      return had === undefined || (env[name] ?? '') !== '' ? [] : [[name, had]];
    }),
  );

export interface ToInstall extends Pick<ServicePath, 'left'> {
  readonly now: OwnService;
  // The data folder, by its real path.
  readonly data: string;
  readonly settings: ServiceSettings;
  // The variables that stay as the service had them.
  readonly kept: Readonly<Record<string, string>>;
}

// All that can be known to be wrong before anything is stopped or written. Only the data folder is made,
// if it is not there.
export const lookBeforeInstall = (starter: string, at: AtService): ToInstall => {
  const { home, warn } = at;
  const now = ownService(at, starter);
  if (now.trouble !== undefined) throw new StartError(`${now.trouble}\nNothing was changed.`);
  if (now.settings?.isChanged === true) {
    throw new StartError(
      `${now.file} was changed since fluxd wrote it, and that would be lost. To have it written anew: fluxd service remove, then fluxd service install`,
    );
  }
  const kept = keptFrom(at.env, now);
  const env = { ...at.env, ...kept };
  const { path, left } = servicePath(env['PATH'] ?? '', home);
  const repos = reposOf(env);
  const data = openDataFolder(env, home, warn);
  const isSet = (env['FLUXD_DATA'] ?? '') !== '';
  const given = { PATH: path, ...(isSet && { FLUXD_DATA: data }), ...repos };
  // One that somebody started at a terminal would keep the service out. While the service runs on this
  // folder, it is the service itself that has it.
  const isOwn =
    now.state?.pid !== undefined &&
    now.settings !== undefined &&
    openDataFolder(now.settings.env, home) === data;
  if (!isOwn) holdFolder(data)();
  return { now, data, left, kept, settings: { starter, home, env: given } };
};
