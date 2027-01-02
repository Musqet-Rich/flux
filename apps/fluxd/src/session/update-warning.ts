import type { FluxItem, QueueItem } from '@flux/protocol';

import { moment } from '../terminal/moment.ts';

const minute = 60_000;

// `after`: when it is surely over. The time is told without its seconds, and a cut comes up to one later.
const wordsFor = (time: string, after: string): string =>
  [
    'This is from Flux, and needs no answer.',
    'Flux on this computer is about to be updated.',
    `If your turn still runs at ${time}, or sooner if the operator says so, it is cut: commands, subagents and background work end.`,
    'Files stay.',
    'Go on with your work, and do not end your turn for this.',
    'Write down now what only you or your subagents know, and begin nothing long.',
    'After a cut Flux or the operator tells you how it goes on.',
    `If you still run after ${after}, the update did not happen.`,
  ].join(' ');

// What an agent is told in its turn before an update cuts it, which is then at the latest (ADR 0069, point
// 15). By the clock of this computer, as that is the one the agent can ask.
export const updateWarning = (id: string, cutsAt: number): QueueItem => ({
  id,
  from: 'flux',
  what: 'update' satisfies FluxItem,
  mode: 'steer',
  status: 'given',
  message: { text: wordsFor(moment.clock(cutsAt), moment.clock(cutsAt + minute)) },
});
