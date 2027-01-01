import type { TestContext } from 'node:test';

import type { MadeUpBox } from '../made-up-box.ts';
import { aboutService } from './about-service.ts';
import { changedBy } from './changed-by.ts';
import { leftOut } from './left-out.ts';
import type { Place } from './look-at.ts';
import { places } from './places.ts';
import { repoOfV2 } from './repo-of-v2.ts';
import type { SessionsOfV2 } from './sessions-of-v2.ts';
import { sessionsOfV2 } from './sessions-of-v2.ts';
import type { V3Service } from './v3-as-service.ts';
import { v3AsService } from './v3-as-service.ts';

export interface ServicesOfBoth {
  readonly v2: SessionsOfV2;
  // Once it was installed.
  readonly v3: () => V3Service;
  // V3, with an app and a session that has had one turn.
  readonly installV3: () => Promise<void>;
  // Does this, and gives all of V3 that is another one after it. That should be nothing.
  readonly v2Does: (act: () => Promise<unknown>) => Promise<string[]>;
  // The same for V2, and for these programs that it has left behind.
  readonly v3Does: (act: () => Promise<unknown>, left?: readonly number[]) => Promise<string[]>;
}

const withService = (place: Place, which: 'v2' | 'v3', more: Place['leftOut']): Place => ({
  ...place,
  leftOut: [...place.leftOut, ...more],
  asks: { ...place.asks, ...aboutService.of(which) },
});

// V2 as a service with a turn that goes on, and what V3 needs beside it.
export const servicesOfBoth = async (t: TestContext, box: MadeUpBox): Promise<ServicesOfBoth> => {
  const repo = await repoOfV2(box);
  const v2 = await sessionsOfV2(t, box, repo);
  let installed: V3Service | undefined;
  const v3 = (): V3Service => {
    if (installed === undefined) throw new TypeError('V3 was not installed');
    return installed;
  };
  const ofV3 = (): Place => withService(places.ofV3(v3(), repo), 'v3', leftOut.asServices.v2Acts);
  return {
    v2,
    v3,
    installV3: async () => {
      installed = await v3AsService(t, box);
      await installed.works('the first job');
    },
    v2Does: changedBy(ofV3),
    v3Does: (act, left = []) =>
      changedBy(() =>
        withService(places.ofV2(box, repo, v2, left), 'v2', leftOut.asServices.v3Acts),
      )(act),
  };
};
