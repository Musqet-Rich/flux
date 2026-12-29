import { isGivenBack } from './is-given-back.ts';
import { isRecord } from './is-record.ts';
import type { Shelf, Trial } from './shelf.ts';
import type { StoredPair } from './stored-pair.ts';
import { storedPair } from './stored-pair.ts';

const pairOn = (kept: unknown): StoredPair | undefined =>
  isRecord(kept) && storedPair.isStored(kept['pair']) ? kept['pair'] : undefined;

// Changes the pair and nothing beside it, if it is still that of the same key.
const changePair = async (
  shelf: Shelf,
  publicKey: string,
  next: (pair: StoredPair) => StoredPair,
): Promise<void> => {
  await shelf.change((now) => {
    const pair = pairOn(now);
    return isRecord(now) && pair?.publicKey === publicKey ? { ...now, pair: next(pair) } : now;
  });
};

const move = async (shelf: Shelf, trial: Trial): Promise<void> => {
  const stored = pairOn(await shelf.read());
  if (stored?.wrapped === undefined) return;
  const pair = await storedPair.open(stored);
  // Tried elsewhere first: here a browser that still loses it would lose everything.
  if (pair === undefined || !(await isGivenBack(trial, pair))) return;
  const { publicKey } = pair;
  // Another tab may have come to the end already.
  await changePair(shelf, publicKey, (now) =>
    now.wrapped === undefined ? now : { ...now, privateKey: pair.privateKey },
  );
  const back = pairOn(await shelf.read());
  if (back?.privateKey === undefined) return;
  if ((await storedPair.open({ publicKey, privateKey: back.privateKey })) === undefined) return;
  await changePair(shelf, publicKey, (now) =>
    now.privateKey === undefined ? now : { publicKey, privateKey: now.privateKey },
  );
};

// Once a browser does not lose keys any more, one that was wrapped is kept as it is and the wrapped
// one is deleted, with no new pairing. Wherever it is stopped, one of the two is there and works. If
// it fails, all stays as it was until the next start.
export const moveKey = async (shelf: Shelf, trial: Trial): Promise<void> => {
  try {
    await move(shelf, trial);
  } catch {
    // Such as a full disk.
  }
};
