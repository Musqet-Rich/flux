import type { Page } from './navigation.ts';
import type { Place } from './place-address.ts';

// The browser takes a moment to go back. Another Escape or click before it has would go one further,
// out of what is behind the window that is closed. So a place is left once.
export const oneStepBack = (
  now: () => Place,
  history: Pick<Page['history'], 'go'>,
): ((by: number) => void) => {
  let left: Place | undefined;
  return (by) => {
    if (left === now()) return;
    left = now();
    history.go(-by);
  };
};
