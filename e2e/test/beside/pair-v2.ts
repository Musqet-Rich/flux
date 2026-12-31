import { spawnSync } from 'node:child_process';

import { runningService } from '../running-service.ts';
import type { V2Files } from './load-v2.ts';
import type { PairedDevice } from './v2-device.ts';
import { v2Device } from './v2-device.ts';

// A device with a link that the daemon of V2 gives, as soon as that answers.
export const pairV2 = async (
  { daemon, protocol }: Pick<V2Files, 'daemon' | 'protocol'>,
  env: Readonly<Record<string, string>>,
): Promise<PairedDevice> => {
  let said = '';
  const look = (): string | null => {
    const { stdout, stderr } = spawnSync(process.execPath, [daemon, 'pair'], {
      env,
      encoding: 'utf8',
    });
    said = stderr;
    return /pair a device within 10 minutes: (\S+)/u.exec(stdout)?.[1] ?? null;
  };
  const link = await runningService.until('V2 gives a link', look).catch((error: unknown) => {
    throw new TypeError(`V2 gives no link. The last that it said: ${said}`, { cause: error });
  });
  return v2Device(protocol, link);
};
