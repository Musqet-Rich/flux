import { lstatSync, readFileSync, statSync } from 'node:fs';

import type { AtService } from './at-service.ts';
import type { ServiceState } from './launchd.ts';
import { serviceFile, type ServiceFileRead } from './service-file.ts';

export interface OwnService {
  readonly file: string;
  // What its file says, if it is there and some fluxd wrote it.
  readonly settings?: ServiceFileRead;
  // Nothing if launchd does not know it.
  readonly state?: ServiceState;
  // Why it is none of ours, so nothing may be done to it.
  readonly trouble?: string;
}

const isSame = (one: string, other: string): boolean => {
  if (one === other) return true;
  const [a, b] = [one, other].map((path) => statSync(path, { throwIfNoEntry: false }));
  return a !== undefined && b !== undefined && a.ino === b.ino && a.dev === b.dev;
};

const readFile = (file: string): ServiceFileRead | 'gone' | undefined => {
  const there = lstatSync(file, { throwIfNoEntry: false });
  if (there === undefined) return 'gone';
  return there.isFile() ? serviceFile.read(readFileSync(file, 'utf8')) : undefined;
};

// launchd has one service of this name for each user. It goes by neither the home folder nor the program,
// so it may be that of another installed fluxd, or of one with another home folder. Without a starter
// that is not asked.
export const ownService = (
  { home, launchd }: Pick<AtService, 'home' | 'launchd'>,
  starter?: string,
): OwnService => {
  const file = serviceFile.pathIn(home);
  const found = readFile(file);
  const state = launchd.state();
  const known = { file, ...(state && { state }) };
  const byHand = `launchctl bootout ${launchd.service}`;
  // A file can be left over here from before another fluxd took its place.
  const isFromElsewhere = state?.path !== undefined && !isSame(state.path, file);
  if (found === 'gone' || (found !== undefined && isFromElsewhere)) {
    if (state === undefined) return known;
    const trouble = `launchd has a service of this name, but its file is not in this home folder (${file}). It may be that of a fluxd with another home folder. Only if you deleted the file yourself, end the service with: ${byHand}`;
    return { ...known, trouble };
  }
  if (found === undefined) {
    return {
      ...known,
      trouble: `${file} was not written by fluxd. Look at the file and move it away if nobody needs it.`,
    };
  }
  const settings = { ...known, settings: found };
  if (starter === undefined || isSame(found.starter, starter)) return settings;
  const isThere = statSync(found.starter, { throwIfNoEntry: false }) !== undefined;
  const way = isThere
    ? `To take it away: '${found.starter}' service remove`
    : `That one is gone. To take its service away, type: ${byHand}; rm '${file}'`;
  return {
    ...settings,
    trouble: `the service is that of another installed fluxd, ${found.starter}. ${way}`,
  };
};
