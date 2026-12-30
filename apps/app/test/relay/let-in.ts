// A browser that a real fluxd has just let in. Not a test itself.
import type { Mock } from 'vitest';
import { vi } from 'vitest';

import type { Agent } from '../../../fluxd/src/agent/agent.ts';
import type { Connection } from '../../src/connection/connection.ts';
import { watched } from '../../src/connection/watched.ts';
import type { Directing } from '../../src/list/directing.ts';
import type { NewSession } from '../../src/new/new-session.ts';
import { fileParts } from '../../src/files/file-parts.ts';
import { newSession } from '../../src/new/new-session.ts';
import { pairingAt } from '../pairing-world.ts';
import { reached } from '../reached.ts';
import type { NewAtFluxd } from './new-at-fluxd.ts';
import { newAtFluxd } from './new-at-fluxd.ts';

export interface LetIn extends NewAtFluxd {
  connection: Connection;
  // The start of a session, as its screen has it, and the sessions that were opened with it.
  fresh: NewSession;
  opened: Mock<(session: string) => void>;
}

export const letIn = async (agent?: Agent): Promise<LetIn> => {
  const fluxd = await newAtFluxd(agent);
  fluxd.terminal.type('yes');
  await pairingAt(fluxd.pairing, 'joined');
  const connection = await fluxd.visit();
  await reached(connection.boxes, ({ boxes }) => boxes.some(({ awake }) => awake));
  const opened = vi.fn<(session: string) => void>();
  const place = watched({ session: undefined, isChat: true });
  const { attached } = fileParts(connection);
  const fresh = newSession({
    connection,
    navigation: { now: place.now, open: opened },
    isPhone: watched(false),
    attached,
    direct: vi.fn<Directing['direct']>(),
  });
  return { ...fluxd, connection, opened, fresh };
};
