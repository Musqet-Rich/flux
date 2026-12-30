import type { CompactPoint, SessionState } from '@flux/protocol';

// Less than this between what compacting leaves and the point, and it would compact again at once.
const leastRoom = 20_000;
// Above what is left, where the setting leaves too little room.
const raisedBy = 50_000;

type Known = Pick<SessionState, 'compactAt'> | undefined;

export interface PointAfter {
  readonly at: number;
  // Not even at the most that its model allows is there room for more turns.
  readonly isFull: boolean;
}

const kept = (state: Known, setting: number, why: 'room' | 'window'): number | undefined => {
  const { compactAt } = state ?? {};
  // It holds only for the setting that it was made for.
  return compactAt?.setting === setting && compactAt.why === why ? compactAt.at : undefined;
};

// What an agent is started with. It cuts that to its window itself.
const wanted = (state: Known, setting: number): number => kept(state, setting, 'room') ?? setting;

// `most`: the largest size at which its model can compact, if the agent says so. Else what it said
// before.
const at = (state: Known, setting: number, most = kept(state, setting, 'window')): number =>
  Math.min(wanted(state, setting), most ?? Infinity);

// Once it was compacted to this size.
const after = (
  state: Known,
  setting: number,
  left: number,
  most = kept(state, setting, 'window'),
): PointAfter => {
  const now = at(state, setting, most);
  if (now - left >= leastRoom) return { at: now, isFull: false };
  const raised = Math.min(left + raisedBy, most ?? Infinity);
  return { at: raised, isFull: raised - left < leastRoom };
};

// As the state has it: nothing if it is what the setting says.
const stored = (point: number, setting: number): CompactPoint | null =>
  point === setting ? null : { at: point, setting, why: point > setting ? 'room' : 'window' };

// At which size a session compacts: at the setting, unless its model has no room for that, or
// compacting leaves too much for it (4-session-life, 3.9).
export const compactPoint = { leastRoom, wanted, at, after, stored };
