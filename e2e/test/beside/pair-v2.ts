import { spawnSync } from 'node:child_process';

import { runningService } from '../running-service.ts';
import type { InTime } from './in-time.ts';
import type { V2Files } from './load-v2.ts';
import type { PairedDevice } from './v2-device.ts';
import { v2Device } from './v2-device.ts';

const longest = 30_000;

// A device with a link that the daemon of V2 gives, as soon as that answers.
export const pairV2 = async (
  { daemon, protocol }: Pick<V2Files, 'daemon' | 'protocol'>,
  env: Readonly<Record<string, string>>,
  inTime: InTime,
): Promise<PairedDevice> => {
  let said = '';
  const end = performance.now() + longest;
  const look = (): string | null => {
    const left = Math.ceil(end - performance.now());
    if (left <= 0) throw new TypeError(`not within ${String(longest / 1000)} seconds`);
    // Nothing else goes on here meanwhile, not even the time of the test.
    const { stdout, stderr } = spawnSync(process.execPath, [daemon, 'pair'], {
      env,
      encoding: 'utf8',
      timeout: left,
      killSignal: 'SIGKILL',
    });
    said = stderr;
    return /pair a device within 10 minutes: (\S+)/u.exec(stdout)?.[1] ?? null;
  };
  const link = await runningService.until('V2 gives a link', look).catch((error: unknown) => {
    throw new TypeError(`V2 gives no link. The last that it said: ${said}`, { cause: error });
  });
  return v2Device(protocol, link, inTime);
};
