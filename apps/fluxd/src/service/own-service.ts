import { lstatSync, readFileSync, statSync } from 'node:fs';

import type { AtService } from './at-service.ts';
import { isSameFile } from './is-same-file.ts';
import type { ServiceFileRead } from './service-file.ts';
import type { ServiceManager, ServiceState } from './service-manager.ts';

export interface OwnService {
  readonly file: string;
  // What its file says, if it is there and some fluxd wrote it.
  readonly settings?: ServiceFileRead;
  // Nothing if it is there only as a file, or not at all.
  readonly state?: ServiceState;
  // Why it is none of ours, so nothing may be done to it.
  readonly trouble?: string;
}

const readFile = (
  file: string,
  read: ServiceManager['file']['read'],
): ServiceFileRead | 'gone' | undefined => {
  const there = lstatSync(file, { throwIfNoEntry: false });
  if (there === undefined) return 'gone';
  return there.isFile() ? read(readFileSync(file, 'utf8')) : undefined;
};

// launchd and systemd have one service of this name for each user. They go by neither the home folder nor the program,
// so it may be that of another installed fluxd, or of one with another home folder. Without a starter
// that is not asked.
export const ownService = (
  { home, launchd }: Pick<AtService, 'home' | 'launchd'>,
  starter?: string,
): OwnService => {
  const file = launchd.file.pathIn(home);
  const found = readFile(file, launchd.file.read);
  const state = launchd.state();
  const known = { file, ...(state && { state }) };
  const byHand = launchd.toEnd;
  // A file can be left over here from before another fluxd took its place.
  const isFromElsewhere = state?.path !== undefined && !isSameFile(state.path, file);
  if (found === 'gone' || (found !== undefined && isFromElsewhere)) {
    if (state === undefined) return known;
    const trouble = `${launchd.name} has a service of this name, but its file is not in this home folder (${file}). It may be that of a fluxd with another home folder. Only if you deleted the file yourself, end the service with: ${byHand}`;
    return { ...known, trouble };
  }
  if (found === undefined) {
    return {
      ...known,
      trouble: `${file} was not written by fluxd. Look at the file and move it away if nobody needs it.`,
    };
  }
  const settings = { ...known, settings: found };
  if (starter === undefined || isSameFile(found.starter, starter)) return settings;
  const isThere = statSync(found.starter, { throwIfNoEntry: false }) !== undefined;
  const way = isThere
    ? `To take it away: '${found.starter}' service remove`
    : `That one is gone. To take its service away, type: ${byHand}; rm '${file}'`;
  return {
    ...settings,
    trouble: `the service is that of another installed fluxd, ${found.starter}. ${way}`,
  };
};
