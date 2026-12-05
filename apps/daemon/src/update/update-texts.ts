import type { StoppedSession } from '../self-update-marker.ts';

// The words a graceful self-update (ADR 0048) writes into sessions as the box: the warning a busy
// session is sent before the swap, and the message each session the restart stopped is sent
// after it. Kept in one place so the agent, the tests and the docs read the same text.

const minutes = (ms: number): string => {
  const n = Math.max(1, Math.ceil(ms / 60_000));
  return n === 1 ? 'about a minute' : `about ${n} minutes`;
};

const warning = (from: string, to: string, leftMs: number): string =>
  `Flux: Flux will update from ${from} to ${to} in ${minutes(leftMs)}, sooner if every session is idle first, and restart your process. Get to a safe point and commit or save your work now. Your background tasks, subagents and timers will be stopped. After the restart you will be told which, and can carry on.`;

const taskLine = (task: StoppedSession['tasks'][number]): string =>
  task.agentType === undefined
    ? `- ${task.description}`
    : `- ${task.description} (${task.agentType})`;

const stoppedPart = (stopped: StoppedSession): string =>
  stopped.tasks.length === 0
    ? 'No background task or subagent of yours was open.'
    : `These background tasks and subagents of yours were stopped:\n${stopped.tasks.map(taskLine).join('\n')}\nStart again the ones you still need.`;

// `extra`, a section appended after the rest (a "what's new" note for agents, a later slice).
const restarted = (
  versions: { from: string | null; to: string },
  stopped: StoppedSession,
  extra?: string,
): string => {
  const from = versions.from === null ? '' : ` from ${versions.from}`;
  const parts = [
    `Flux: Flux was updated${from} to ${versions.to}, and the restart stopped your process.`,
    stoppedPart(stopped),
    'Re-arm any timer or scheduled wake-up you had set; Flux cannot see those.',
    ...(stopped.asking
      ? ['Your open question (flux_ask) was cancelled: ask again if you still need the answer.']
      : []),
    'Check your work is saved, then carry on with the task you were on. If you had finished it, end your turn.',
    ...(extra === undefined || extra === '' ? [] : [extra]),
  ];
  return parts.join('\n\n');
};

export const updateTexts: { warning: typeof warning; restarted: typeof restarted } = {
  warning,
  restarted,
};
