import type { CommandName, RefusedCode } from '@flux/protocol';
import { ids } from '@flux/protocol';

import type { CommandEntry } from '../commands/command-entry.ts';
import type { LogStore } from '../log/log-store.ts';
import { team } from './team.ts';

const asSession = 'session:';

// What a manager may ask of a session in its team. Whom it may open is `whyNotOpened`'s to say.
const orders: ReadonlySet<string> = new Set<CommandName>([
  'session.open',
  'session.send',
  'session.stop',
  'session.model',
  'session.update',
  // Of an order that waits. Whether it names one is for `cancel` to say.
  'cancel',
]);
// Also a manager's, and not built yet.
const later: ReadonlySet<string> = new Set<CommandName>(['session.clear']);

// Whether a session may have this done (3-security, 3.6). It goes by who is what when the command is
// done, not when it was written, so a Director that was replaced meanwhile gets nothing more done.
export const mayManage = (
  log: LogStore,
  { log: from, body: { by, term, to, name } }: CommandEntry,
): 'yes' | RefusedCode => {
  const sender = team.row(log, by.slice(asSession.length));
  // One that its owner did not write, or wrote before another box took the session over.
  const isReal = sender?.owner === ids.boxOf(from) && sender.term === term;
  if (!sender || !isReal || !team.isThere(sender)) return 'not_allowed';
  const role = team.roleOf(log, sender);
  if (role !== 'director' && role !== 'lead') return 'not_allowed';
  if (later.has(name)) return 'unsupported';
  if (!orders.has(name)) return 'not_allowed';
  if (name === 'session.open') return 'yes';
  const target = team.row(log, to);
  return target && team.leads(log, sender, target) ? 'yes' : 'not_allowed';
};
