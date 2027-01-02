import type { QueueItem } from './session-bodies.ts';

// What an item in the queue from Flux itself is: its `what` (4-session-life, 2.1). A later 3.x may add
// some.
export type FluxItem =
  // The agent is to go on where it stopped.
  | 'carry_on'
  // Where it works from now on, or that it got no worktree, with all that it was still to be told.
  | 'worktree'
  // Reports for a manager.
  | 'wake'
  // What became of a pull request that the session waited for.
  | 'pull_request'
  // It has no text and is never anything but `given`: the agent read these reports itself.
  | 'reports_read'
  // That an update is about to cut its turn. It only ever goes into a turn that runs, so it is never `waiting`.
  | 'update';

const ofItsWork = new Set<string>(['carry_on', 'worktree'] satisfies FluxItem[]);

// Whether it is about the work that the agent was at. Such an item goes before all others, opens a turn
// as `carry_on`, and is dropped once that work is not to go on. Flux wrote nothing else before it said
// what an item is. One that a later 3.x added is a message like any other.
const isOfItsWork = ({ from, what }: Pick<QueueItem, 'from' | 'what'>): boolean =>
  from === 'flux' && ofItsWork.has(what ?? 'carry_on');

// Whether it brings a manager its reports (6-director, 3.3).
const isWake = ({ from, what }: Pick<QueueItem, 'from' | 'what'>): boolean =>
  from === 'flux' && what === 'wake';

// Whether it only warns of an update. Nothing is asked with it, and it is never given again.
const isOfUpdate = ({ from, what }: Pick<QueueItem, 'from' | 'what'>): boolean =>
  from === 'flux' && what === 'update';

// Whether the operator or a manager wrote it. What Flux puts there, of whatever kind, is nobody's word:
// nobody asks for more with it, and nobody has to send it again.
const isWritten = ({ from }: { readonly from?: unknown }): boolean => from !== 'flux';

export const fluxItem: {
  isOfItsWork: typeof isOfItsWork;
  isWake: typeof isWake;
  isOfUpdate: typeof isOfUpdate;
  isWritten: typeof isWritten;
} = { isOfItsWork, isWake, isOfUpdate, isWritten };
