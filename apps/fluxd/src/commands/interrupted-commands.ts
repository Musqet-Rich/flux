import { ids } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { SessionParts } from '../session/session-parts.ts';

// The results of all that this box had started and not finished when its last fluxd ended. Nobody
// does it again, as nobody knows how far it came (2-messages-versions, 3.2).
export const interruptedCommands = ({ box, log }: Pick<SessionParts, 'box' | 'log'>): Draft[] =>
  log
    .openCommands()
    .map(({ body }) => body.id)
    .filter((id) => log.results(id).some((one) => ids.boxOf(one.log) === box))
    .map((id) => ({
      kind: 'command.result',
      body: { id, state: 'failed', code: 'interrupted' },
    }));
