import type { BoxPresence } from '@flux/protocol';

import type { Value } from '../connection/value-list.ts';
import { valuesNow } from '../page/values-now.ts';

export interface BoxChoice {
  box: string;
  name: string;
  isAwake: boolean;
}

// The boxes a session can be started on, and the one that is meant: the one chosen, for as long as it
// is there, or else the first that is awake.
export const boxChoices = (
  boxes: readonly BoxPresence[],
  values: readonly Value[],
  chosen: string | null,
): { all: readonly BoxChoice[]; meant: BoxChoice | undefined } => {
  const all = boxes.map(({ box, awake }) => ({
    box,
    name: valuesNow.boxName(values, box) ?? `Box ${box.slice(0, 6)}`,
    isAwake: awake,
  }));
  const meant =
    all.find(({ box }) => box === chosen) ?? all.find(({ isAwake }) => isAwake) ?? all[0];
  return { all, meant };
};
