import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';

import type { World } from '../begin.ts';
import { begin } from '../begin.ts';
import { loadV2 } from './load-v2.ts';
import type { Place } from './look-at.ts';
import { lookAt } from './look-at.ts';
import { onlyHereFirst } from './only-here-first.ts';
import type { Person } from './person.ts';
import { person } from './person.ts';
import { places } from './places.ts';
import type { V2 } from './start-v2.ts';
import { startV2 } from './start-v2.ts';
import type { SessionOfV2 } from './work-of-v2.ts';
import { workOfV2 } from './work-of-v2.ts';

export interface Both extends Pick<Person, 'branches'> {
  readonly v3: World;
  // Once it was started.
  readonly v2: () => V2;
  readonly startV2: () => Promise<void>;
  // A session of V2 in the repo that both use, which has had one turn and left a program behind.
  readonly work: (branch: string) => Promise<SessionOfV2>;
  // Does this, and gives all of V3 that is another one after it. That should be nothing.
  readonly v2Does: (act: () => Promise<unknown>) => Promise<string[]>;
  // The same, for V2.
  readonly v3Does: (act: () => Promise<unknown>) => Promise<string[]>;
}

const compared =
  (placeOf: () => Place): Both['v2Does'] =>
  async (act) => {
    const place = placeOf();
    const before = await lookAt.now(place);
    await act();
    return lookAt.differences(before, await lookAt.now(place));
  };

// V3 with its app in a browser, and what V2 needs beside it in the same home. Both use one clone.
export const both = async (t: TestContext): Promise<Both> => {
  const v3 = await begin(t, 'wide', { NODE_OPTIONS: onlyHereFirst });
  const { box } = v3;
  const { repo, branches } = await person(v3);
  const files = await loadV2(box.folder);
  const { work, left } = workOfV2(t, repo);
  let started: V2 | undefined;
  const v2 = (): V2 => {
    assert.ok(started, 'V2 was not started');
    return started;
  };
  return {
    v3,
    branches,
    v2,
    startV2: async () => {
      started = await startV2(t, box, files);
    },
    work: (branch) => work(v2(), branch),
    v2Does: compared(() => places.ofV3(v3, repo)),
    v3Does: compared(() => places.ofV2(box, repo, v2(), left())),
  };
};
