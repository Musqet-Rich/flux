import type { StoppedSession } from '../self-update-marker.ts';

// The words a graceful self-update (ADR 0048) writes into sessions as the box: the warning a busy
// session is sent before the swap, the message each session the restart stopped is sent after
// it, and the note a warned session gets when the swap fails instead. Kept in one place so the
// agent, the tests and the docs read the same text, and so a start can tell these rows from a
// sender's (`isOwn`): a `msg.user` row does not say who wrote it.

const warningHead = 'Flux: Flux will update from ';
const restartedHead = 'Flux: Flux was updated';
const abandonedHead = 'Flux: the update of Flux from ';

const minutes = (ms: number): string => {
  const n = Math.max(1, Math.ceil(ms / 60_000));
  return n === 1 ? 'about a minute' : `about ${n} minutes`;
};

const warning = (from: string, to: string, leftMs: number): string =>
  `${warningHead}${from} to ${to} in ${minutes(leftMs)}, sooner if every session is idle first, and restart your process. Get to a safe point, commit or save your work now, then end your turn. Your background tasks, subagents and timers will be stopped. After the restart you will be told which, and can carry on.`;

// Sent to each warned session when the swap fails after the wait (ADR 0048 § 8): nothing was
// stopped, and the agent that stood down for the restart picks its work up again.
const abandoned = (from: string, to: string): string =>
  `${abandonedHead}${from} to ${to} did not happen: the install failed, and Flux is not restarting. Your process, background tasks, subagents and timers are still running. If you stopped work for the update, carry on with the task you were on. If you had finished it, end your turn.`;

const isOwn = (text: string): boolean =>
  [warningHead, restartedHead, abandonedHead].some((head) => text.startsWith(head));

const taskLine = (task: StoppedSession['tasks'][number]): string =>
  task.agentType === undefined
    ? `- ${task.description}`
    : `- ${task.description} (${task.agentType})`;

const taskList = (stopped: StoppedSession): string =>
  `These background tasks and subagents of yours were stopped:\n${stopped.tasks.map(taskLine).join('\n')}`;

const rearm = 'Re-arm any timer or scheduled wake-up you had set; Flux cannot see those.';

// A turn cut off mid-call: the agent saw only the transport fail.
const interruptedCall =
  'Any tool call you were in when the daemon stopped (for example flux_pr or another Flux tool) was interrupted with an error such as "Connection closed"; call it again.';

// A question an older daemon's `flux_ask` was waiting on when it stopped to update.
const askCancelled =
  'Your open question (flux_ask) was cancelled, and flux_ask is gone: if you still need the answer, ask it in your reply.';

// The same, for a session whose turn is reported: its manager hears the question through a report.
const askCancelledRouted =
  'Your open question (flux_ask) was cancelled, and flux_ask is gone: if you still need the answer, make it a flux_report question before you end your turn.';

// Its manager was told it resumes by itself, and hears how that turn ends (ADR 0048 § 6).
const reported =
  'Your manager has been told you are resuming and hears how this turn ends: finish it with one flux_report.';

// A session that was at work and carries on by itself.
const resumeParts = (stopped: StoppedSession, reports: boolean): string[] => [
  ...(stopped.running ? [interruptedCall] : []),
  stopped.tasks.length === 0
    ? 'No background task or subagent of yours was open.'
    : `${taskList(stopped)}\nStart again the ones you still need.`,
  rearm,
  ...(stopped.asking === true ? [reports ? askCancelledRouted : askCancelled] : []),
  'Check your work is saved, then carry on with the task you were on. If you had finished it, end your turn.',
  ...(reports ? [reported] : []),
];

// A session whose stopped turn was its manager's (ADR 0042 § 12): the manager is told it
// restarted and sends again what it still needs, so resuming here would do the work twice.
const routedParts = (stopped: StoppedSession): string[] => [
  ...(stopped.tasks.length === 0 ? [] : [taskList(stopped)]),
  ...(stopped.asking === true ? [askCancelledRouted] : []),
  'Your manager has been told you restarted and will send again what it still needs. Do not resume the task you were on or restart its tasks; end your turn.',
];

// An idle session: nothing of its was open but a timer it may have set.
const idleParts = [`${rearm} Otherwise end your turn.`];

// What the session does next: `wait` for its manager, which the start left a `restarted` entry for
// the turn it stopped; `report` to its manager how what it resumes ends; or just `resume`.
type Then = 'wait' | 'report' | 'resume';

const bodyOf = (stopped: StoppedSession, then: Then): string[] => {
  if (then === 'wait') return routedParts(stopped);
  return stopped.idle ? idleParts : resumeParts(stopped, then === 'report');
};

// `extra`, a section appended after the rest: the "what's new" note (ADR 0051).
const restarted = (
  versions: { from: string | null; to: string },
  stopped: StoppedSession,
  then: Then,
  extra?: string,
): string => {
  const from = versions.from === null ? '' : ` from ${versions.from}`;
  const parts = [
    `${restartedHead}${from} to ${versions.to}, and the restart stopped your process.`,
    ...bodyOf(stopped, then),
    ...(extra === undefined || extra === '' ? [] : [extra]),
  ];
  return parts.join('\n\n');
};

export const updateTexts: {
  warning: typeof warning;
  restarted: typeof restarted;
  abandoned: typeof abandoned;
  isOwn: typeof isOwn;
} = { warning, restarted, abandoned, isOwn };
