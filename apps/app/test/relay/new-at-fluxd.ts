// A browser that is pairing with a real fluxd. Not a test itself.
import type { Agent } from '../../../fluxd/src/agent/agent.ts';
import { pairingAt } from '../pairing-world.ts';
import type { BegunPairing } from './begun-pairing.ts';
import { begunPairing } from './begun-pairing.ts';
import type { FluxdThatPairs } from './fluxd-that-pairs.ts';
import { fluxdThatPairs } from './fluxd-that-pairs.ts';

export interface NewAtFluxd
  extends Omit<FluxdThatPairs, 'digits' | 'link'>, Omit<BegunPairing, 'shelf'> {
  // Both show digits, and the terminal waits for its answer.
  digits: { app: string; box: string | undefined };
}

export const newAtFluxd = async (agent?: Agent): Promise<NewAtFluxd> => {
  const { link, digits: shown, ...fluxd } = await fluxdThatPairs(agent);
  const { pairing, visit } = begunPairing(link);
  const { digits } = await pairingAt(pairing, 'digits');
  return { ...fluxd, pairing, digits: { app: digits, box: await shown() }, visit };
};
