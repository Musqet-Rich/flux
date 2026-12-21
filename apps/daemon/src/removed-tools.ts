// The tools Flux 2.0 removed (ADR 0063 § 12.2), each with what replaces it. A harness refuses a
// name it was not given before Flux sees the call, so every harness lists them as stubs
// (Resolved question 4): a one-line "Removed in 2.0" description and a call whose only behaviour
// is the error naming the replacement, so an agent on an old prompt corrects itself. They do no
// work, so they are not aliases. Drop the stubs in 2.1.
//
// The floor's (every session's server: flux-mcp.ts, pi/flux-pi-extension.ts) and the manager
// server's are kept apart, so each server lists only the names its own tools replaced.

// flux_ask and flux_notify are replaced by different calls by tier (§ 3, § 4).
const tellReport = 'end your turn with flux_report';
const tellReply = 'say it in your reply, and call flux_push only if you need the operator now';
const byTier = (managed: boolean): string => (managed ? tellReport : tellReply);
const fixed = (text: string) => (): string => text;

const floor: Record<string, (managed: boolean) => string> = {
  flux_ask: byTier,
  flux_notify: byTier,
  flux_compact: fixed(
    'Flux compacts your context itself at the end of a turn. When it warns you, save your notes to .flux/state.md and finish your turn as usual',
  ),
  flux_help: fixed('read the Flux manual at the path in the role card of your prompt'),
  flux_file_send: fixed(
    'write the file into the shared folder your prompt names, if it names one, and give its path in your reply',
  ),
  flux_pr_status: fixed('call flux_pr'),
  flux_pr_wait: fixed(
    'call flux_pr, which subscribes you to the PR, and end your turn: a review, finished checks, a conflict or the merge wakes you',
  ),
};

const manager: Record<string, string> = {
  flux_session_wait:
    'end your turn: in a chain a report from the session wakes you, otherwise read it later with flux_read',
  flux_session_answer: 'answer with flux_send',
  flux_sessions_list: 'call flux_read with no target',
  flux_session_read: 'call flux_read with the target',
  flux_events_read: 'call flux_read with full: true',
  flux_session_open: 'call flux_open',
  flux_session_send: 'call flux_send',
  flux_session_broadcast: 'call flux_send with a list of ids or "children"',
  flux_session_close: 'call flux_update with archive: true',
  flux_session_rename: 'call flux_update with a title',
};

export interface RemovedStub {
  name: string;
  description: string;
  inputSchema: { type: 'object'; properties: Record<string, never> };
}

const message = (name: string, replacement: string): string =>
  `${name} was removed in Flux 2.0: ${replacement}.`;

const stub = (name: string, replacement: string): RemovedStub => ({
  name,
  description: `Removed in 2.0: ${replacement}.`,
  inputSchema: { type: 'object', properties: {} },
});

const floorStubs = (managed: boolean): RemovedStub[] =>
  Object.entries(floor).map(([name, text]) => stub(name, text(managed)));

const managerStubs = (): RemovedStub[] =>
  Object.entries(manager).map(([name, text]) => stub(name, text));

// The error for a removed floor tool, or null for any other name.
const floorError = (name: unknown, managed: boolean): string | null => {
  const text = typeof name === 'string' && Object.hasOwn(floor, name) ? floor[name] : undefined;
  return text === undefined ? null : message(String(name), text(managed));
};

// The error for a removed manager tool, or null for any other name.
const managerError = (name: unknown): string | null => {
  const text = typeof name === 'string' && Object.hasOwn(manager, name) ? manager[name] : undefined;
  return text === undefined ? null : message(String(name), text);
};

export const removedTools: {
  floorStubs: typeof floorStubs;
  managerStubs: typeof managerStubs;
  floorError: typeof floorError;
  managerError: typeof managerError;
} = { floorStubs, managerStubs, floorError, managerError };
