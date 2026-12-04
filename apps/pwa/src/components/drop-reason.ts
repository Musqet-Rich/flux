// Why the box dropped a held write (`write.dropped.reason`, ADR 0042 § 20), in words, for the
// timeline's row and the composer's draft offer. The reason is an open set, so one this build
// does not know is shown as the box wrote it.

const reasons: Record<string, string> = {
  interrupt: 'the agent was stopped',
  restart: 'the session restarted',
  clear: 'the context was cleared',
  archive: 'the session was archived',
  'daemon restarted': 'the daemon restarted',
  'delivery failed': 'the agent could not be started to take it',
  closed: 'the session was closed',
};

export const dropReason = (reason: string): string => reasons[reason] ?? reason;
