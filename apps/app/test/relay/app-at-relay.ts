// An app that is paired with one box at the real relay. Not a test itself.
import type { Seam } from '../../src/connection/seam.ts';
import { Home } from '../../src/line/home.ts';
import { relaySeam } from '../../src/line/relay-seam.ts';
import { MemoryShelf } from '../memory-shelf.ts';
import { add, person, ScriptedBox } from '../scripted-box.ts';
import { host } from './host.ts';
import type { RealRelay } from './real-relay.ts';
import { realRelay } from './real-relay.ts';

export interface AppAtRelay {
  relay: RealRelay;
  box: ScriptedBox;
  // Takes the box away from the relay.
  leave: () => void;
  // The app in one more tab.
  tab: () => Promise<Seam>;
}

export const appAtRelay = async (): Promise<AppAtRelay> => {
  const [relay, app, one] = await Promise.all([realRelay(), person(), person()]);
  const box = new ScriptedBox(one);
  box.records = [add(box, 'full', box), add(app, 'app', box)];
  const leave = await host(relay.port, box);
  const shelf = new MemoryShelf();
  const at = { id: box.id, key: box.pair.publicKey };
  await Home.keep(shelf, { pair: app.pair, relay: relay.url, box: at });
  const tab = async (): Promise<Seam> => {
    const home = await Home.open(shelf);
    if (home === undefined) throw new Error('nothing was kept');
    return relaySeam(home);
  };
  return { relay, box, leave, tab };
};
