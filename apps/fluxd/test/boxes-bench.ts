import type { BenchBox } from './bench-box.ts';
import { benchBox } from './bench-box.ts';
import type { Person } from './people.ts';
import { person } from './people.ts';
import type { RealRelay } from './real-relay.ts';
import { realRelay } from './real-relay.ts';

export interface BoxesBench {
  relay: RealRelay;
  // A member of all.
  app: Person;
  // By their ids, the lowest first.
  boxes: BenchBox[];
}

// So many boxes at one relay, each a full member to all others, and one app. `programs`: the file of the
// fluxd of each. None runs yet.
export const boxesBench = async (programs: readonly string[]): Promise<BoxesBench> => {
  const [relay, app] = [await realRelay(), await person()];
  const made = await Promise.all(programs.map((program) => benchBox(relay, app, program)));
  await Promise.all(
    made.map(({ id, before }) =>
      before(async ({ members }) => {
        await members.add({ key: app.key, type: 'app', name: undefined });
        const others = made.filter((one) => one.id !== id);
        for (const { pair } of others) {
          // One after the other, as each is judged by those before it.
          // oxlint-disable-next-line eslint/no-await-in-loop
          await members.add({ key: pair.publicKey, type: 'full', name: undefined });
        }
      }),
    ),
  );
  return { relay, app, boxes: made.toSorted((a, b) => (a.id < b.id ? -1 : 1)) };
};
