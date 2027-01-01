import type { TestContext } from 'node:test';

import type { MadeUpBox } from '../made-up-box.ts';
import type { V2Files } from './load-v2.ts';
import { pairV2 } from './pair-v2.ts';
import { programsOfV2 } from './programs-of-v2.ts';
import { relayOfV2 } from './relay-of-v2.ts';
import type { Ready } from './run-until.ts';
import { runUntil } from './run-until.ts';
import { v2Environment } from './v2-environment.ts';
import { v2Settings } from './v2-settings.ts';
import type { V2Device } from './v2-talk.ts';

export interface V2 {
  // Of its relay.
  readonly address: string;
  // The numbers of its daemon and its relay.
  readonly programs: () => number[];
  readonly device: () => V2Device;
  // Ends the daemon by this signal, starts it again, and has the device connect anew.
  readonly restart: (signal: NodeJS.Signals) => Promise<void>;
  readonly stop: () => Promise<void>;
  // After a stop.
  readonly start: () => Promise<void>;
}

// V2 in the home of this box, as if both were installed by one person. Its relay and its daemon, and a
// device that is paired with it.
export const startV2 = async (t: TestContext, box: MadeUpBox, files: V2Files): Promise<V2> => {
  const programs = await programsOfV2(box.folder, files);
  const base = v2Settings.base(box, programs.folder);
  const relay = await relayOfV2(t, { base, pages: programs.folder, file: files.relay });
  const { address } = relay;
  const env = v2Settings.daemon(base, address, programs.agent);
  const run = (): Promise<Ready> => {
    v2Environment.check(box.folder, env);
    return runUntil(t, env, [files.daemon, 'daemon'], /run `flux pair` to pair a device/u);
  };
  let daemon = await run();
  v2Environment.check(box.folder, env);
  // Of the daemon that runs then.
  const inTime: Ready['inTime'] = (what, act) => daemon.inTime(what, act);
  const { connect, pair } = await pairV2(files, env, inTime);
  let device = await connect();
  await pair(device);
  const end = async (signal: NodeJS.Signals): Promise<void> => {
    device.close();
    daemon.child.kill(signal);
    try {
      await inTime(`V2 ends at ${signal}`, daemon.ended);
    } finally {
      // No other one starts beside it.
      daemon.child.kill('SIGKILL');
    }
  };
  const start = async (): Promise<void> => {
    daemon = await run();
    device = await connect();
  };
  return {
    address,
    programs: () => [daemon.pid, relay.pid],
    device: () => device,
    restart: async (signal) => {
      await end(signal);
      await start();
    },
    stop: () => end('SIGTERM'),
    start,
  };
};
