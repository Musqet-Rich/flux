import { realpathSync } from 'node:fs';
import { sep } from 'node:path';

import type { OwnService } from '../service/own-service.ts';
import { StartError } from '../start-error.ts';
import { removeWords } from './remove-words.ts';
import type { ServiceToRemove } from './service-to-remove.ts';
import { typedPath } from './typed-path.ts';
import { visible } from './visible.ts';

const typedOr = (path: string | undefined): string | undefined =>
  path === undefined ? undefined : typedPath(path);

// Only the file knows these, and by the last of the lines it is gone. `place` is where the data will be.
const variablesOf = (service: OwnService | undefined, place?: string): string => {
  const { FLUXD_DATA: data, FLUXD_REPOS: repos } = service?.settings?.env ?? {};
  const at = place ?? typedOr(data);
  const reposAt = typedOr(repos);
  const set = [
    ...(at === undefined ? [] : [`FLUXD_DATA=${at} `]),
    ...(reposAt === undefined ? [] : [`FLUXD_REPOS=${reposAt} `]),
  ];
  return set.length === 0 ? '' : `env ${set.join('')}`;
};

// Two things that would go with the rest, though a person would miss them: the data, if somebody has it in
// the folder of the versions, and what somebody wrote into the file of the service.
export const refuseLoss = (
  { service, data }: ServiceToRemove,
  versions: string,
  isWithData: boolean,
): void => {
  if (`${data}${sep}`.startsWith(`${realpathSync.native(versions)}${sep}`)) {
    const first = service === undefined ? '' : 'type `fluxd service remove`, then ';
    throw new StartError(
      `the data folder ${visible(data)} is in the folder of the versions, which goes. Nothing was changed. To keep your data, ${first}move that folder to another place, and then type, with that place: ${variablesOf(service, '<place>')}fluxd remove`,
    );
  }
  if (service?.settings?.isChanged === true) {
    throw new StartError(
      `${visible(service.file)} was changed since fluxd wrote it, and that would be lost. Nothing was changed. Keep a copy if you need it. Then type these, one after the other, of which the first ends fluxd and the turns in it:\n  fluxd service remove\n  ${variablesOf(service)}${removeWords.typed(isWithData)}`,
    );
  }
};
