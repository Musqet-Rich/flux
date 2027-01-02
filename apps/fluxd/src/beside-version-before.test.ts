// @full-writes
import { beforeAll, expect, test, vi } from 'vitest';

import { bothVersions } from '../test/both-versions.ts';
import type { BenchBox } from '../test/bench-box.ts';
import { benchBox } from '../test/bench-box.ts';
import { boxesBench } from '../test/boxes-bench.ts';
import { person } from '../test/people.ts';
import { realRelay } from '../test/real-relay.ts';
import { untilBox } from '../test/until-box.ts';
import { versionOf } from '../test/version-of.ts';

// Boxes of this version and of the one before it, as programs. For a candidate `FLUXD_BEFORE` has the
// published files of that.

let programs = { new: '', before: '' };
beforeAll(async () => {
  programs = await bothVersions();
});

const isAwake = ({ awake }: { awake: boolean }): boolean => awake;
const isAway = ({ awake }: { awake: boolean }): boolean => !awake;

// Once what its terminal shows of the members is as the test wants it.
const untilMembers = (box: BenchBox, isSo: (shown: string) => boolean): Promise<void> =>
  vi.waitFor(
    async () => {
      const shown = await box.members();
      if (!isSo(shown)) throw new TypeError(shown);
    },
    { interval: 100, timeout: 15_000 },
  );

test.each([
  ['lower', 0],
  ['higher', 1],
])(
  'a box of this version, with the %s id, and one of the version before work together',
  async (_, at) => {
    const files = [programs.before, programs.before];
    files[at] = programs.new;
    const { boxes } = await boxesBench(files);
    const [ours, theirs] = [boxes[at], boxes[1 - at]] as [BenchBox, BenchBox];
    const [one, other] = [await person(), await person()];
    await ours.before(({ members }) => members.add({ key: one.key, type: 'app', name: 'One' }));
    await theirs.before(({ members }) => members.add({ key: other.key, type: 'app', name: 'Two' }));
    await Promise.all([ours.start(), theirs.start()]);
    const app = await ours.app();
    const { version } = await untilBox(app, theirs, isAwake);
    expect(version).toBe(await versionOf(theirs.program));
    // Each has heard of the app of the other.
    await Promise.all([
      untilMembers(ours, (shown) => shown.includes('Two')),
      untilMembers(theirs, (shown) => shown.includes('One')),
    ]);
    // And hears of a removal, whichever of the two it is done at.
    await ours.remove(other.id);
    await untilMembers(theirs, (shown) => !shown.includes('Two'));
    await theirs.remove(one.id);
    await untilMembers(ours, (shown) => !shown.includes('One'));

    await theirs.kill();
    await untilBox(app, theirs, isAway);
    await theirs.start();
    await untilBox(app, theirs, isAwake);
    expect(ours.errors() + theirs.errors()).toBe('');
  },
  60_000,
);

test.each(['new', 'before'] as const)(
  'a stranger, a limited and a removed box get nothing from a box of the %s version',
  async (which) => {
    const [relay, app, phone] = [await realRelay(), await person(), await person()];
    const box = await benchBox(relay, app, programs[which]);
    const [full, ...outsiders] = (await Promise.all(
      ['full', 'stranger', 'limited', 'removed'].map(() => benchBox(relay, app, programs.new)),
    )) as [BenchBox, BenchBox, BenchBox, BenchBox];
    const [stranger, limited, removed] = outsiders;
    await box.before(async ({ members }) => {
      await members.add({ key: app.key, type: 'app', name: undefined });
      await members.add({ key: phone.key, type: 'app', name: 'Phone' });
      for (const { pair } of [full, removed]) {
        // One after the other, as each is judged by those before it.
        // oxlint-disable-next-line eslint/no-await-in-loop
        await members.add({ key: pair.publicKey, type: 'full', name: undefined });
      }
      await members.add({ key: limited.pair.publicKey, type: 'limited', name: undefined });
      members.remove(removed.id);
    });
    // Each of them takes itself for a full member of the same network.
    await Promise.all(
      [full, ...outsiders].map((one) =>
        one.before(({ members }) =>
          members.add({ key: box.pair.publicKey, type: 'full', name: undefined }),
        ),
      ),
    );
    await box.start();
    await Promise.all([full, ...outsiders].map((one) => one.start()));
    await untilMembers(full, (shown) => shown.includes('Phone'));
    // Its own room, a call, and the next one: the first one is over.
    await vi.waitFor(
      () => {
        for (const { wire } of [stranger, limited]) {
          expect(wire.calls().length).toBeGreaterThanOrEqual(3);
        }
      },
      { interval: 100, timeout: 20_000 },
    );
    // That one was told so, and has not called again.
    expect(removed.wire.calls()).toHaveLength(2);
    for (const shown of await Promise.all(outsiders.map(({ members }) => members()))) {
      expect(shown).not.toContain('Phone');
    }
    const listed = (await (await box.app()).ask('values.list', {})).flatMap(({ boxes }) => boxes);
    const awake = listed.filter((one) => isAwake(one)).map(({ box: id }) => id);
    for (const { id } of outsiders) expect(awake).not.toContain(id);
    expect(box.errors()).toBe('');
  },
  60_000,
);
