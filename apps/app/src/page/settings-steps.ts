import type { Navigation, Page } from './navigation.ts';
import type { Place } from './place-address.ts';

interface Parts {
  now: () => Place;
  history: Page['history'];
  // Goes to a place, as a step of its own or in place of the one that is there. `state` is kept with
  // it by the browser, also over a reload.
  push: (state: string, to: Partial<Place>) => void;
  replace: (state: unknown, to: Partial<Place>) => void;
}

// What a step of the settings says of the ones before it.
const overPage = 'settings over the page';
const overMenu = 'settings over their menu';
// The page was opened at that menu, so there is nothing of ours before it.
const overLoneMenu = 'settings over a lone menu';

// The ways in, about and out of the settings. Going back leads from a page to the menu, and from
// there to what is behind them.
export const settingsSteps = ({
  now,
  history,
  push,
  replace,
}: Parts): Pick<Navigation, 'openSettings' | 'backToMenu' | 'closeSettings'> => {
  const state = (): unknown => history.state;
  // The browser takes a moment to go back. Another Escape or click before it has would go one
  // further, out of what is behind the settings.
  let left: Place | undefined;
  const goBack = (by: number): void => {
    if (left === now()) return;
    left = now();
    history.go(-by);
  };
  return {
    openSettings: (page) => {
      const { settings } = now();
      const to = { settings: { page } };
      if (settings === undefined) push(overPage, to);
      // From one page to another the menu stays one step back.
      else if (settings.page !== undefined) replace(state(), to);
      else if (page !== undefined) push(state() === overPage ? overMenu : overLoneMenu, to);
    },
    backToMenu: () => {
      if (now().settings?.page === undefined) return;
      if (state() === overMenu || state() === overLoneMenu) goBack(1);
      else replace(state(), { settings: { page: undefined } });
    },
    closeSettings: () => {
      if (now().settings === undefined) return;
      if (state() === overPage) goBack(1);
      else if (state() === overMenu) goBack(2);
      else replace(null, { settings: undefined });
    },
  };
};
