// A box at which an app can be paired. Not a test itself.
import type { PairingLink } from '@flux/protocol';
import { openPairing } from '@flux/protocol';

import type { BoxEnd } from './box-end.ts';
import { add, person, ScriptedBox } from './scripted-box.ts';

export interface PairingBox {
  box: ScriptedBox;
  // Opens a pairing at the box, as `fluxd pair` does, and gives its link.
  link: () => PairingLink;
  // The operator says yes to the one who called last, or to another one.
  approve: (end?: BoxEnd) => Promise<void>;
}

// `relay`: where it can be reached.
export const pairingBox = async (relay: string): Promise<PairingBox> => {
  const box = new ScriptedBox(await person());
  box.records = [add(box, 'full', box)];
  return {
    box,
    link: () => {
      box.pairing = openPairing(box.pair);
      box.welcome = () => Promise.resolve();
      return { relay, key: box.pair.publicKey, secret: box.pairing.secret };
    },
    approve: async (end = box.end) => {
      await end.got.count(1);
      if (end.candidate === undefined) throw new Error('nobody wants in');
      const { key, name } = end.candidate;
      const { id } = box;
      box.records.push(
        JSON.stringify({
          kind: 'add',
          id: end.caller,
          type: 'app',
          key,
          time: 2,
          through: id,
          name,
        }),
      );
      box.pairing = undefined;
      box.welcome = (next: BoxEnd) => next.list();
      await end.list();
    },
  };
};
