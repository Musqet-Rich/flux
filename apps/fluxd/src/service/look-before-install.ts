import { isAbsolute } from 'node:path';

import { openDataFolder } from '../open-data-folder.ts';
import { StartError } from '../start-error.ts';
import type { AtService } from './at-service.ts';
import { keptFrom } from './kept-from.ts';
import { type OwnService, ownService } from './own-service.ts';
import { refuseHeld } from './refuse-held.ts';
import type { ServiceSettings } from './service-file.ts';
import { type ServicePath, servicePath } from './service-path.ts';

const reposOf = (env: NodeJS.ProcessEnv): Record<string, string> => {
  const repos = env['FLUXD_REPOS'] ?? '';
  if (repos === '') return {};
  if (isAbsolute(repos)) return { FLUXD_REPOS: repos };
  throw new StartError('FLUXD_REPOS is not a whole path. Set it to one, or leave it out.');
};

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
  refuseHeld(data, now, home);
  return { now, data, left, kept, settings: { starter, home, env: given } };
};
