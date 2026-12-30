import type { Details } from '../src/details/details.ts';

// Of a box that keeps none.
export const noDetails: Pick<Details, 'started' | 'ended' | 'over' | 'piece' | 'titlesOf'> = {
  started: () => {},
  ended: () => {},
  over: () => {},
  piece: (): undefined => {},
  titlesOf: () => ({ titles: [], all: 0 }),
};
