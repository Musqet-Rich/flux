import type { Details } from '../src/details/details.ts';

// Of a box that keeps none.
export const noDetails: Pick<Details, 'started' | 'ended' | 'over' | 'piece'> = {
  started: () => {},
  ended: () => {},
  over: () => {},
  piece: (): undefined => {},
};
