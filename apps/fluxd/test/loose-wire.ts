import type { Socket } from 'node:net';
import { connect, createServer } from 'node:net';
import { onTestFinished } from 'vitest';

export interface LooseWire {
  // What the box takes for the relay.
  url: URL;
  // Nothing gets through, and all that was connected ends.
  cut: () => void;
  // What is connected now never brings anything again, and nobody is told: as after a sleep.
  freeze: () => void;
  mend: () => void;
}

// Between one box and the relay.
export const looseWire = async (port: number): Promise<LooseWire> => {
  const pairs = new Set<readonly [Socket, Socket]>();
  let isCut = false;
  const server = createServer((box) => {
    if (isCut) {
      box.destroy();
      return;
    }
    const relay = connect(port, '127.0.0.1');
    const pair = [box, relay] as const;
    pairs.add(pair);
    box.pipe(relay).pipe(box);
    for (const one of pair) {
      one.on('error', () => {});
      one.on('close', () => {
        pairs.delete(pair);
        for (const each of pair) each.destroy();
      });
    }
  });
  const { promise: listening, resolve } = Promise.withResolvers<void>();
  server.listen(0, '127.0.0.1', resolve);
  await listening;
  const endAll = (): void => {
    for (const pair of pairs) for (const one of pair) one.destroy();
  };
  onTestFinished(() => {
    endAll();
    server.close();
  });
  const bound = server.address();
  const own = typeof bound === 'object' && bound !== null ? bound.port : 0;
  return {
    url: new URL(`http://127.0.0.1:${String(own)}`),
    cut: () => {
      isCut = true;
      endAll();
    },
    freeze: () => {
      for (const [box, relay] of pairs) {
        box.unpipe(relay).resume();
        relay.unpipe(box).resume();
      }
    },
    mend: () => {
      isCut = false;
    },
  };
};
