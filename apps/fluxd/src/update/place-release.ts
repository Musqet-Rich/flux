import { join } from 'node:path';

import { trustedKeys } from '../release/trusted-keys.ts';
import { fillVersion, type ToFill } from './fill-version.ts';
import { isPlaced } from './is-placed.ts';
import { type AtProgram, nodeFor } from './node-for.ts';
import { type NotPlaced, notPlaced } from './not-placed.ts';
import { switchVersion } from './switch-version.ts';
import { tryVersion } from './try-version.ts';
import { updateLimits } from './update-limits.ts';
import { withProgram } from './with-program.ts';

// `release` is from `findRelease`. Only a test gives `keys`, `source` and `limits`.
export interface ToPlace extends Omit<ToFill, 'keys'>, AtProgram {
  readonly keys?: readonly string[];
}

export type Switched = { readonly ok: true } | NotPlaced;

export interface PlacedRelease {
  readonly version: string;
  // Puts it in force, by one rename. If it was not done, the one in force is the one that was. The fluxd
  // that runs goes on as it is until it is started again.
  readonly switchTo: () => Promise<Switched>;
  // It is not to be put in force. The next update takes what is there or clears it.
  readonly drop: () => void;
}

export type Placing = { readonly ok: true; readonly placed: PlacedRelease } | NotPlaced;

const withinOf = ({ limits }: ToPlace): number => limits?.starter ?? updateLimits.starter;

const switchTo = (order: ToPlace, text: string): Promise<Switched> =>
  withProgram<{ readonly ok: true }>(order.program, async (now) => {
    const { release, keys = trustedKeys, running, program, env } = order;
    const { version, node: lowest } = release.manifest;
    const isDone = now.says.current.version === version;
    if (!isDone && now.text !== text) return notPlaced.changed;
    if (!isPlaced(join(now.versions, version), release, keys)) return notPlaced.changed;
    // Without the signal, which is for the loading: that may be called off once it is done.
    const found = await nodeFor(release.manifest, { program, env, within: withinOf(order) });
    if (!found.ok) return found;
    switchVersion.put(program, now, { version, node: lowest }, running);
    return { ok: true };
  });

// Loads a release, puts it beside the version that runs and tries once whether it starts, all while that
// one goes on. Nothing of it is in force before `switchTo`, which may come much later: nobody is kept from
// going back in between, and it looks at everything anew (ADR 0069).
export const placeRelease = (order: ToPlace): Promise<Placing> =>
  withProgram<Placing & { readonly ok: true }>(order.program, async (now) => {
    const { release, signal, program, env, keys = trustedKeys, limits } = order;
    const { version } = release.manifest;
    if (switchVersion.isBelow(version, now.says.highest)) return notPlaced.changed;
    const looked = await nodeFor(release.manifest, {
      program,
      env,
      within: withinOf(order),
      signal,
    });
    if (!looked.ok) return looked;
    const refused = await fillVersion({ ...order, keys }, now);
    if (refused !== undefined) return refused;
    const file = join(now.versions, version, 'fluxd.mjs');
    const within = limits?.trial ?? updateLimits.trial;
    const wrong = await tryVersion({ node: looked.node, file, version, env, within, signal });
    if (signal.aborted) return notPlaced.unreachable(version);
    if (wrong !== undefined) return notPlaced.doesNotStart(version, wrong);
    return {
      ok: true,
      placed: { version, switchTo: () => switchTo(order, now.text), drop: () => {} },
    };
  });
