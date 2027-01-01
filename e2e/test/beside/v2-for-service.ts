import { homedir } from 'node:os';
import type { TestContext } from 'node:test';

import type { MadeUpBox } from '../made-up-box.ts';
import type { InTime } from './in-time.ts';
import { inTime } from './in-time.ts';
import type { V2Files } from './load-v2.ts';
import { programsOfV2 } from './programs-of-v2.ts';
import type { RelayOfV2 } from './relay-of-v2.ts';
import { relayOfV2 } from './relay-of-v2.ts';
import { tellWhy } from './tell-why.ts';
import type { InstalledV2 } from './v2-service-command.ts';
import { v2Settings } from './v2-settings.ts';

// Its relay, and what its command for the service is started with. launchd gives the daemon the home of
// the user, so the command has the same.
export const v2ForService = async (
  t: TestContext,
  box: MadeUpBox,
  files: V2Files,
): Promise<{ relay: RelayOfV2; v2: InstalledV2; inTime: InTime }> => {
  const programs = await programsOfV2(box.folder, files);
  const base = v2Settings.base(box, programs.folder);
  const relay = await relayOfV2(t, { base, pages: programs.folder, file: files.relay });
  const env = { ...v2Settings.daemon(base, relay.address, programs.agent), HOME: homedir() };
  return {
    relay,
    v2: { folder: box.folder, daemon: files.daemon, env },
    inTime: inTime(() => tellWhy.saidByV2(box.folder)),
  };
};
