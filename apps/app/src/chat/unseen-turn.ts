import type { SessionRow } from '@flux/protocol';

// The turn whose result is new to the operator, once it has ended (4-session-life, 2.3: `seen`). A
// session with one does not settle by itself, so whoever has it on screen has to say so.
export const unseenTurn = ({ seen, state }: SessionRow): string | undefined => {
  const turn = state?.turn ?? undefined;
  if (turn === undefined || typeof turn.ended !== 'number' || turn.id === seen) return undefined;
  return turn.id;
};
