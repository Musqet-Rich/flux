// What a device keeps of its own, with nothing kept before. Not a test itself.
import { watched } from '../src/connection/watched.ts';
import type { LightOrDark } from '../src/page/device-look.ts';
import { openTeams } from '../src/page/open-teams.ts';
import { panel } from '../src/page/panel.ts';
import type { Screen } from '../src/page/screen-of.ts';
import { HandServed } from './hand-served.ts';
import { HandPush } from './hand-push.ts';

const none = (): undefined => undefined;

export const plainDevice = (): Pick<Screen, 'look' | 'panel' | 'push' | 'teams'> & {
  served: HandServed;
} => {
  const wish = watched<string | null>(null);
  const [mode, size] = [watched<LightOrDark>('system'), watched(15)];
  return {
    look: { mode, setMode: mode.set, size, setSize: size.set },
    panel: panel({ now: () => null, set: none }),
    teams: openTeams({ now: () => null, set: none }),
    push: { browser: new HandPush(), wish },
    served: new HandServed(),
  };
};
