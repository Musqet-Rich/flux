import { instructionWords } from './instruction-words.ts';
import { roleCard } from './role-card.ts';
import type { SessionLog } from './session-log.ts';
import type { SessionParts } from './session-parts.ts';
import type { Standing } from './standing-words.ts';

// All that an agent has to go by until it is told otherwise, in the order that it is told. The card is
// first, as after compacting there may be no room for both.
export const whatHolds = (
  parts: Pick<SessionParts, 'log' | 'notes'>,
  session: SessionLog,
): readonly Standing[] => [roleCard.standing(parts, session), instructionWords(parts.log)];
