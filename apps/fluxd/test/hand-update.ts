import type { UpdateHere } from '../src/update/box-updates.ts';
import type { Finding, FoundRelease } from '../src/update/find-release.ts';
import type { NotPlaced } from '../src/update/not-placed.ts';
import type { Switched } from '../src/update/place-release.ts';
import type { WentBack } from '../src/update/went-back.ts';
import { bell } from './bell.ts';
import { madeRelease } from './made-release.ts';

export type UpdateStep = 'find' | 'place' | 'switch' | 'drop' | 'restart';

export interface HandUpdate {
  readonly here: UpdateHere;
  // What was done, in order.
  readonly did: UpdateStep[];
  // Until this was done.
  readonly until: (step: UpdateStep) => Promise<void>;
  // What each comes to, from now on.
  finding: Finding;
  placing: NotPlaced | undefined;
  switched: Switched;
  // If the operator went back.
  went: WentBack | undefined;
  // What happens in each before it is over.
  during: Partial<Record<UpdateStep, () => unknown>>;
}

const { version, commit, date, node } = madeRelease.toMake;
export const nextVersion = version;
const nothing = new Uint8Array();
const release: FoundRelease = {
  manifest: { product: 'fluxd', version, commit, date, node, files: [] },
  signed: { manifest: nothing, signature: nothing },
};

export const found = { ok: true, release, newerNotTrusted: false } as const satisfies Finding;

export const notPlaced = (says: string): NotPlaced => ({ ok: false, why: 'unreachable', says });

// An update whose steps outside the box do nothing but what the test says.
export const handUpdate = (isService = true): HandUpdate => {
  const did: UpdateStep[] = [];
  const { ring, until } = bell();
  const step = async (name: UpdateStep): Promise<void> => {
    did.push(name);
    ring();
    await hand.during[name]?.();
  };
  const hand: HandUpdate = {
    did,
    until: (name) => until(() => did.includes(name)),
    finding: found,
    placing: undefined,
    switched: { ok: true },
    went: undefined,
    during: {},
    here: {
      isService,
      wentBack: () => hand.went,
      find: async () => {
        await step('find');
        return hand.finding;
      },
      place: async () => {
        await step('place');
        if (hand.placing) return hand.placing;
        const switchTo = async (): Promise<Switched> => {
          await step('switch');
          return hand.switched;
        };
        const drop = (): void => void step('drop');
        return { ok: true, placed: { version: nextVersion, switchTo, drop } };
      },
      restart: () => void step('restart'),
    },
  };
  return hand;
};
