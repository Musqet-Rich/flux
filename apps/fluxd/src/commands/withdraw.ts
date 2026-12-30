import { sessionLog } from '../session/session-log.ts';
import type { SessionParts } from '../session/session-parts.ts';
import type { Outcome } from './outcome.ts';
import { queueCommands } from './queue-commands.ts';

// A manager takes back an order to a session that it leads now, whoever gave it (6-director, 3.2). What the
// operator sent is none, and neither is anything but a message. `inTime`: its agent was never given the
// order, and will not be. That is so too if it was withdrawn before, or refused.
export const withdraw = (parts: SessionParts, to: string, id: string): Outcome => {
  const { log } = parts;
  const order = log.command(id)?.body;
  if (order && !order.by.startsWith('session:')) return { refused: 'not_allowed' };
  if (order?.to !== to || order.name !== 'session.send') return { refused: 'not_possible' };
  const results = log.results(id);
  if (results.length === 0) {
    const body = { id, state: 'refused', code: 'cancelled' };
    return { entries: [{ kind: 'command.result', body }], answer: { inTime: true } };
  }
  const session = sessionLog(parts, to);
  const item = [...session.queue(), ...session.toKnow()].find((one) => one.id === id);
  const isOver =
    session.removed().includes(id) || results.some(({ body }) => body.state === 'refused');
  return {
    entries: item ? queueCommands.remove(session, item) : [],
    answer: { inTime: item !== undefined || isOver },
  };
};
