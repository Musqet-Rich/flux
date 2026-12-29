// The app's seam at a real fluxd, with the real relay in between. Not a test itself.
import type { WholeBox } from '../../../fluxd/test/whole-box.ts';
import { wholeBox } from '../../../fluxd/test/whole-box.ts';
import type { Seam } from '../../src/connection/seam.ts';
import { Home } from '../../src/line/home.ts';
import { relaySeam } from '../../src/line/relay-seam.ts';
import { MemoryShelf } from '../memory-shelf.ts';

export interface AppAtFluxd extends WholeBox {
  member: Home;
  seam: Seam;
}

// The app is a member of the box, which is not started yet.
export const appAtFluxd = async (): Promise<AppAtFluxd> => {
  const made = await wholeBox();
  const { box, app, relay } = made;
  const at = { id: box.id, key: box.pair.publicKey };
  const own = { pair: app.pair, relay: relay.url.origin, box: at };
  const member = await Home.keep(new MemoryShelf(), own);
  return { ...made, member, seam: relaySeam(member) };
};
