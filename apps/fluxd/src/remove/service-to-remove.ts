import { type OwnService, ownService } from '../service/own-service.ts';
import { StartError } from '../start-error.ts';
import { dataToRemove } from './data-to-remove.ts';
import type { ToRemove } from './to-remove.ts';

export interface ServiceToRemove {
  // Nothing if this fluxd has none.
  readonly service: OwnService | undefined;
  // The file of a service that is of another fluxd, and stays.
  readonly otherService: string | undefined;
  readonly data: string;
  // Where its repos are, as the service has it, or else this terminal. Nothing if it is not set.
  readonly repos: string | undefined;
}

// The service of the fluxd with this starter as it is now, and the data folder that this is about. Refuses if
// nobody can say whose it is.
export const serviceToRemove = (
  { env, home, launchd }: Pick<ToRemove, 'env' | 'home' | 'launchd'>,
  starter: string,
): ServiceToRemove => {
  const now = launchd && ownService({ home, launchd }, starter);
  // With settings it is known to be that of another fluxd, which goes on. Without them it may be this one.
  if (now?.trouble !== undefined && now.settings === undefined) {
    throw new StartError(`${now.trouble}\nNothing was changed.`);
  }
  const isOther = now?.trouble !== undefined;
  const service = isOther || now?.settings === undefined ? undefined : now;
  const data = dataToRemove(env, home, service?.settings);
  const { FLUXD_REPOS: repos } = service?.settings?.env ?? env;
  return {
    service,
    data,
    repos: repos === '' ? undefined : repos,
    otherService: isOther ? now.file : undefined,
  };
};
