// An app that is paired with a box, and has its own wire to the relay. Not a test itself.
import type { Reached } from '../../../fluxd/test/app-line.ts';
import type { LooseWire } from '../../../fluxd/test/loose-wire.ts';
import { looseWire } from '../../../fluxd/test/loose-wire.ts';
import type { Person } from '../../../fluxd/test/people.ts';
import type { Connection } from '../../src/connection/connection.ts';
import { Home } from '../../src/line/home.ts';
import { relaySeam } from '../../src/line/relay-seam.ts';
import { MemoryShelf } from '../memory-shelf.ts';
import { connect } from './connect.ts';

export const pairedByWire = async (
  port: number,
  { pair }: Person,
  { id, pair: { publicKey: key } }: Reached,
): Promise<{ connection: Connection; wire: LooseWire }> => {
  const wire = await looseWire(port);
  const own = { pair, relay: wire.url.origin, box: { id, key } };
  return { wire, connection: connect(relaySeam(await Home.keep(new MemoryShelf(), own))) };
};
