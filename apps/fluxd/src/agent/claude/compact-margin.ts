import { undocumented } from './undocumented.ts';

export interface CompactMargin {
  // How far below its window Claude compacts.
  readonly below: () => number;
  // Takes the window that Claude goes by and the size at which it says that it compacts.
  readonly learn: (window: unknown, compactsAt: unknown) => void;
}

// More than this is no room for one answer, but a number that means something else.
const most = 100_000;

// A later version may compact elsewhere than the ones that Flux was tried with. What one session hears
// of that holds from the next start on.
export const compactMargin = (): CompactMargin => {
  let below = undocumented.belowWindow;
  return {
    below: () => below,
    learn: (window, compactsAt) => {
      if (typeof window !== 'number' || typeof compactsAt !== 'number') return;
      const said = window - compactsAt;
      if (Number.isSafeInteger(said) && said > 0 && said <= most) below = said;
    },
  };
};
