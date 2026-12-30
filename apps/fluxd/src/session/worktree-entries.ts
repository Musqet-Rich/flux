import type { FluxItem } from '@flux/protocol';
import { fluxItem } from '@flux/protocol';

import type { Draft } from '../log/log-store.ts';
import type { WorktreeMade } from '../repos/open-repos.ts';
import { afterTurn } from './after-turn.ts';
import { agentHistory } from './agent-history.ts';
import { backgroundEntry } from './background-entry.ts';
import { folderMessage } from './folder-message.ts';
import type { SessionLog } from './session-log.ts';
import { turnEntries } from './turn-entries.ts';

const { goOn, goByThePerson, placeOf } = folderMessage;

const ours = (log: SessionLog, id: string, status: 'waiting' | 'held', text: string): Draft =>
  log.entry('queue', {
    id,
    from: 'flux',
    what: 'worktree' satisfies FluxItem,
    mode: 'steer',
    status,
    turn: null,
    reports: null,
    message: { text },
  });

// Before the agent is ended to go on elsewhere. The tool refuses while something runs in the
// background, but the agent can have started that after it asked.
const leaves = (log: SessionLog, newId: () => string): Draft[] => {
  const titles = (log.state()?.background ?? []).map(({ title }) => title).join(', ');
  if (titles === '') return [];
  const text = `What you had left running was ended when you got your worktree: ${titles}. It may or may not have taken effect, so look before you run it again.`;
  return [ours(log, newId(), 'waiting', text), ...turnEntries.lost(log), backgroundEntry(log, [])];
};

// Once an agent has another folder than before: one message says where it is now and how it goes on, in
// place of all that Flux had to tell it. If it asked for that worktree itself it may go on by itself. If
// its old one was removed it goes by the message that brought it the new one. Nothing for a session that
// had no turn yet, or none since its context was cleared: that agent knows of no other folder.
const moved = (log: SessionLog, { folder, branch, text }: WorktreeMade, id: string): Draft[] => {
  const { afterTurn: waits } = log.state() ?? {};
  const turn = agentHistory.lastTurn(log.state());
  const hasAsked = (waits?.worktree ?? null) !== null;
  if (!hasAsked && !turn) return [];
  const queue = log.queue();
  const before = queue.filter((one) => fluxItem.isOfItsWork(one));
  const told = before.flatMap(({ message }) => message?.text ?? []);
  const goesOn = hasAsked && (turn?.how === 'finished' || turn?.how === 'cut');
  const isTold = told.some((one) => one.endsWith(goOn));
  const last = goesOn ? goOn : goByThePerson;
  // With nothing of the person's to go by, it waits for that.
  const isDue = goesOn || isTold || log.waiting().some((one) => !fluxItem.isOfItsWork(one));
  const words = [placeOf(folder, branch), text, ...told, ...(isTold ? [] : [last])];
  return [
    ...before.map((item) => turnEntries.drop(log, item)),
    ours(log, id, isDue ? 'waiting' : 'held', words.join(' ')),
  ];
};

// All that came of it.
const made = (log: SessionLog, worktree: WorktreeMade, id: string): Draft[] => {
  const { folder, repo, branch, text } = worktree;
  const waits = afterTurn(log.state(), { worktree: null });
  return [
    turnEntries.note(log, text),
    ...moved(log, worktree, id),
    log.change({
      run: 'finished',
      why: null,
      doing: 'none',
      folder,
      repo,
      branch,
      afterTurn: waits,
    }),
  ];
};

// The agent is not told: it starts only once it has a worktree.
const failed = (log: SessionLog, why: string): Draft[] => [
  turnEntries.note(log, why),
  log.change({ run: 'needs_you', why: 'worktree_failed', doing: 'none' }),
];

const notMade =
  'This is from Flux. The worktree that you asked for could not be made, so you are still in the folder where you were. You may ask for one again.';
const goesOnThere =
  'The worktree could not be made, so the agent goes on in the folder where it was. It may ask for one again.';

// The person writes though the worktree that the agent asked for could not be made. The agent then
// goes on without it, and hears so together with that message. Nothing for a session that was opened
// with a repo: it never starts without its worktree. Without its files that message comes later, so
// "carry on" stays, and with nothing else to do the agent is told to wait for the person.
const givenUp = (
  log: SessionLog,
  newId: () => string,
  { hasFiles, isPerson }: { readonly hasFiles: boolean; readonly isPerson: boolean },
): Draft[] => {
  const { why, afterTurn: waits, turn } = log.state() ?? {};
  if (!waits?.worktree || why !== 'worktree_failed') return [];
  // After an account that ran out, the message of the person goes in place of "carry on". An order goes
  // behind it.
  const isInPlace = turn?.how === 'out' && hasFiles && isPerson;
  const before = isInPlace ? [] : log.queue().filter((one) => fluxItem.isOfItsWork(one));
  const told = before.flatMap(({ message }) => message?.text ?? []);
  const last = hasFiles || told.length > 0 ? [] : [goByThePerson];
  return [
    turnEntries.note(log, goesOnThere),
    ...before.map((item) => turnEntries.drop(log, item)),
    ours(log, newId(), 'waiting', [notMade, ...told, ...last].join(' ')),
    log.change({
      run: 'finished',
      why: null,
      afterTurn: afterTurn(log.state(), { worktree: null }),
    }),
  ];
};

// What is written while a session gets its worktree (4-session-life, 3.1 and 3.5).
export const worktreeEntries = { leaves, made, failed, givenUp };
