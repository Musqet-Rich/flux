import { ids } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { CommandEntry } from './command-entry.ts';

// A Stop while a context was compacted. That is over with fluxd, so the Stop did what it was for: its result
// comes with the end of that, as if no fluxd had gone (`CompactStep.takeUp`).
const isStopOfCompact = (log: SessionParts['log'], { body: { name, to } }: CommandEntry): boolean =>
  name === 'session.stop' && log.values('session.state', to)[0]?.body.doing === 'compact';

// The results of all that this box had started and not finished when its last fluxd ended. Nobody
// does it again, as nobody knows how far it came (2-messages-versions, 3.2).
export const interruptedCommands = ({ box, log }: Pick<SessionParts, 'box' | 'log'>): Draft[] =>
  log
    .openCommands()
    .filter((one) => !isStopOfCompact(log, one))
    .map(({ body }) => body.id)
    .filter((id) => log.results(id).some((one) => ids.boxOf(one.log) === box))
    .map((id) => ({
      kind: 'command.result',
      body: { id, state: 'failed', code: 'interrupted' },
    }));
