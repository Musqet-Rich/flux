import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { TestContext } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';

import { leaveNothing } from '../leave-nothing.ts';

export type Side = 'app' | 'box';

// What the proxy says of the connections that it hands on.
export interface ProxyLines {
  // The relays that the apps, or the boxes, are connected to now, one for each connection.
  readonly at: (whose: Side) => string[];
  // The relay that the last connection of an app, or of a box, went to, whether or not it is still there.
  readonly last: (whose: Side) => string | undefined;
  // How many bytes of the apps it has swallowed on their way to this relay, or from it.
  readonly swallowed: (relay: string) => number;
  // Waits until this is so. If it never is, `what` says what was waited for.
  readonly until: (is: () => boolean | Promise<boolean>, what: string) => Promise<void>;
}

// Longer than an app or a box waits before it connects again. In milliseconds.
const patience = 40_000;

export const proxyLines = (t: TestContext, container: string): ProxyLines => {
  const logs = spawn('docker', ['logs', '--follow', container], {
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  leaveNothing.running(logs);
  t.after(() => {
    logs.kill();
  });
  const lines = new Map<
    string,
    { whose: string; relay: string; isOpen: boolean; swallowed: number }
  >();
  createInterface({ input: logs.stdout }).on('line', (text) => {
    const [what, id = '', one = '', relay = ''] = text.split(' ');
    if (what === 'line') lines.set(id, { whose: one, relay, isOpen: true, swallowed: 0 });
    const line = lines.get(id);
    if (line === undefined) return;
    if (what === 'gone') line.isOpen = false;
    if (what === 'swallowed') line.swallowed += Number(one);
  });
  const at = (side: Side): string[] =>
    [...lines.values()].flatMap(({ whose, relay, isOpen }) =>
      isOpen && whose === side ? [relay] : [],
    );
  const until = async (is: () => boolean | Promise<boolean>, what: string): Promise<void> => {
    const end = performance.now() + patience;
    // oxlint-disable-next-line no-await-in-loop -- looks again
    while (!(await is())) {
      if (performance.now() > end) {
        const now = `apps at: ${at('app').join(', ')}; boxes at: ${at('box').join(', ')}`;
        const all = [...lines.values()].map((one) => `${one.whose} ${one.relay}`).join(', ');
        throw new TypeError(`never so: ${what}. By the proxy, ${now}. All there were: ${all}`);
      }
      // oxlint-disable-next-line no-await-in-loop -- looks again
      await wait(20);
    }
  };
  return {
    at,
    last: (side) => [...lines.values()].findLast(({ whose }) => whose === side)?.relay,
    until,
    swallowed: (relay) =>
      [...lines.values()].reduce((sum, one) => sum + (one.relay === relay ? one.swallowed : 0), 0),
  };
};
