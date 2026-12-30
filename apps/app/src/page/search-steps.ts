import type { Navigation } from './navigation.ts';
import type { StepParts } from './settings-steps.ts';

const overPage = 'search over the page';

export interface SearchSteps extends Pick<
  Navigation,
  'openSearch' | 'closeSearch' | 'leaveSearch'
> {
  // The place may be another one now.
  looked: () => void;
}

// The ways in and out of the search. It leaves no step behind: whoever goes from it to a session is
// first back where they were, so the way back from there is the usual one.
export const searchSteps = ({ now, history, push, replace, goBack }: StepParts): SearchSteps => {
  let after: (() => void) | undefined;
  const closeSearch = (): void => {
    if (now().isSearch !== true) return;
    if (history.state === overPage) goBack(1);
    else replace(null, { isSearch: undefined });
  };
  const looked = (): void => {
    if (now().isSearch === true) return;
    const then = after;
    after = undefined;
    then?.();
  };
  return {
    openSearch: () => {
      if (now().isSearch !== true) push(overPage, { isSearch: true });
    },
    closeSearch,
    // The browser takes a moment to go back, and only then is it known where that is. If the search
    // was opened by its address there is nothing to go back to, and it is closed at once.
    leaveSearch: (then) => {
      if (now().isSearch !== true) return;
      after = then;
      closeSearch();
      looked();
    },
    looked,
  };
};
