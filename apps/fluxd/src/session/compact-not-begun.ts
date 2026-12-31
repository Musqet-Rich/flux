import { AgentGoneError } from '../agent/agent-gone-error.ts';
import type { Compacted } from './compact-entries.ts';
import type { SessionParts } from './session-parts.ts';

type Asked = Extract<Compacted, { how: 'put-off' }>['asked'];

const askedBy = (log: SessionParts['log'], session: string): string => {
  for (const { body } of log.commandsTo(session)) {
    if (body.name === 'session.compact') return body.id;
  }
  return '';
};

// What comes of compacting if there is no agent that could begin. What somebody asked for is put off, and
// is due again at once. An agent that goes away by itself each time would have it tried without end, so for
// one command that happens only once.
export const compactNotBegun = (
  log: SessionParts['log'],
  session: string,
): ((asked: Asked, hasLost: boolean) => Compacted) => {
  let lostFor: string | undefined;
  return (asked, hasLost) => {
    if (!asked || !hasLost) return { how: 'put-off', asked };
    const by = askedBy(log, session);
    if (lostFor === by) return { how: 'failed', reason: new AgentGoneError().message };
    lostFor = by;
    return { how: 'put-off', asked };
  };
};
