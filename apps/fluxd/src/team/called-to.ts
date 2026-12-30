import type { SessionRow } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { shownTitle } from './shown-title.ts';
import { team } from './team.ts';
import type { Named } from './wake-facts.ts';

const roles = { director: 'Director', lead: 'Lead', builder: 'Builder', ordinary: 'session' };

// What Flux calls a session of a team to its manager. Once there are limited members, `limited` and the
// title from the command that opened it come from here (3-security, 3.5).
export const calledTo = (log: LogStore, row: SessionRow): Named => ({
  id: row.session,
  name: `${roles[team.roleOf(log, row)]} ${shownTitle(row)}`,
});
