import type { TestContext } from 'node:test';

import type { MadeUpBox } from '../made-up-box.ts';
import { runningService } from '../running-service.ts';
import { aboutService } from './about-service.ts';
import type { V2Files } from './load-v2.ts';
import { pairV2 } from './pair-v2.ts';
import type { V2 } from './start-v2.ts';
import { v2ForService } from './v2-for-service.ts';
import { v2ServiceCommand } from './v2-service-command.ts';

export interface V2Service extends Pick<V2, 'address' | 'programs' | 'device'> {
  // Kills its daemon, and waits until launchd has started another one that answers.
  readonly crash: () => Promise<void>;
  readonly uninstall: () => Promise<void>;
}

// The number of its daemon, but not this one.
const started = (not?: number): Promise<number> =>
  runningService.until('V2 runs as the service', () => {
    const pid = aboutService.pid('v2');
    return pid === not ? null : pid;
  });

// V2 as its own command installs it, with a relay on this machine and a device that is paired with it.
export const v2AsService = async (
  t: TestContext,
  box: MadeUpBox,
  files: V2Files,
): Promise<V2Service> => {
  const { relay, v2, inTime } = await v2ForService(t, box, files);
  await v2ServiceCommand(v2, 'install');
  let pid = await started();
  const { connect, pair } = await pairV2(files, v2.env, inTime);
  let device = await connect();
  await pair(device);
  return {
    address: relay.address,
    programs: () => [pid, relay.pid],
    device: () => device,
    crash: async () => {
      device.close();
      process.kill(pid, 'SIGKILL');
      pid = await started(pid);
      device = await connect();
      // Its relay takes a device at any time, but it is the daemon that answers.
      await device.ask('sessions.list', {});
    },
    uninstall: async () => {
      device.close();
      await v2ServiceCommand(v2, 'uninstall');
    },
  };
};
