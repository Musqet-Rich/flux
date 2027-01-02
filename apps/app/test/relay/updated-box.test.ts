import { beforeAll, expect, test } from 'vitest';

import type { BoxPresence } from '@flux/protocol';
import type { BenchBox } from '../../../fluxd/test/bench-box.ts';
import { bothVersions } from '../../../fluxd/test/both-versions.ts';
import { boxesBench } from '../../../fluxd/test/boxes-bench.ts';
import { versionOf } from '../../../fluxd/test/version-of.ts';
import { openBox } from '../../../fluxd/src/open-box.ts';
import { reached } from '../reached.ts';
import { pairedWithProgram } from './paired-with-program.ts';

// For a candidate `FLUXD_BEFORE` has the published files of the version before.
let programs = { new: '', before: '' };
beforeAll(async () => {
  programs = await bothVersions();
});

const isAwake =
  (box: string) =>
  ({ boxes }: { boxes: readonly BoxPresence[] }): boolean =>
    boxes.some((one) => one.box === box && one.awake);

test.each(['new', 'before'] as const)(
  'an app goes on after the update of its box, which then finds another one of the %s version',
  async (which) => {
    const { relay, boxes } = await boxesBench([programs[which]]);
    const [other] = boxes as [BenchBox];
    const old = await pairedWithProgram(programs.before, relay.url.origin);
    const { folder, start, stop, shelf } = old;
    const connection = await old.visit();
    await reached(connection, ({ state }) => state === 'ready');
    const key = structuredClone(shelf.value);
    expect(connection.now()).toMatchObject({ version: await versionOf(programs.before) });

    await stop();
    await reached(connection, ({ state }) => state === 'away');
    const box = await openBox(folder);
    await box.members.add({ key: other.pair.publicKey, type: 'full', name: undefined });
    box.close();
    await other.before(({ members }) =>
      members.add({ key: box.pair.publicKey, type: 'full', name: undefined }),
    );
    await other.start();
    const { errors } = start(programs.new);
    await reached(connection.boxes, isAwake(other.id));
    // Nobody has paired it again: it is the same connection, with the same key.
    const state = connection.now();
    expect(state).toMatchObject({ state: 'ready', version: await versionOf(programs.new) });
    expect(shelf.value).toMatchObject({ pair: (key as { pair: object }).pair });
    expect(connection.boxes.now().boxes).toContainEqual(
      expect.objectContaining({ box: other.id, version: await versionOf(other.program) }),
    );
    expect(errors() + other.errors()).toBe('');
  },
  60_000,
);
