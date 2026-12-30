import type { Watched } from '../connection/watched.ts';
import { watched } from '../connection/watched.ts';
import { detailsSteps } from './details-steps.ts';
import { oneStepBack } from './one-step-back.ts';
import type { Place } from './place-address.ts';
import { placeAddress } from './place-address.ts';
import { settingsSteps } from './settings-steps.ts';

export interface Navigation extends Watched<Place> {
  open: (session: string) => void;
  // To the screen for a new one.
  openNew: () => void;
  // To the list.
  back: () => void;
  // The details of the session that is open, and back to its chat.
  openDetails: () => void;
  closeDetails: () => void;
  // From what a tab of the details shows to one file, and back. Only where they are over the chat.
  openFile: () => void;
  closeFile: () => void;
  // The settings, at their menu or at a page.
  openSettings: (page?: string) => void;
  // From a page of the settings to their menu.
  backToMenu: () => void;
  // To what is behind them.
  closeSettings: () => void;
}

export interface Page {
  history: Pick<History, 'state' | 'pushState' | 'replaceState' | 'back' | 'go'>;
  location: Pick<Location, 'hash'>;
  addEventListener: (type: 'popstate' | 'hashchange', heard: () => void) => void;
}

// What a step says of the one before it.
const fromList = 'from the list';
const nothingOver = { isDetails: undefined, isFile: undefined, settings: undefined };

const isSame = (one: Place, other: Place): boolean =>
  one.session === other.session &&
  one.isChat === other.isChat &&
  one.isDetails === other.isDetails &&
  one.isFile === other.isFile &&
  (one.settings === undefined) === (other.settings === undefined) &&
  one.settings?.page === other.settings?.page;

// Which session is open, and whether the settings are: a reload stays where it is, and the back
// gesture of a phone goes from the chat to the list.
export const navigation = (page: Page): Navigation => {
  const nowhere: Place = { session: undefined, isChat: false };
  const place = watched(placeAddress.read(page.location.hash, nowhere));

  const look = (): void => {
    const next = placeAddress.read(page.location.hash, place.now());
    if (!isSame(next, place.now())) place.set(next);
  };
  page.addEventListener('popstate', look);
  page.addEventListener('hashchange', look);

  const addressOf = (to: Partial<Place>): string => placeAddress.write({ ...place.now(), ...to });
  const replace = (state: unknown, to: Partial<Place>): void => {
    page.history.replaceState(state, '', addressOf(to));
    look();
  };
  const push = (state: string, to: Partial<Place>): void => {
    page.history.pushState(state, '', addressOf(to));
    look();
  };
  const goTo = (session?: string): void => {
    const to = { session, isChat: true, ...nothingOver };
    // From one chat to another the list stays one step back.
    if (place.now().isChat) replace(page.history.state, to);
    else push(fromList, to);
  };

  const steps = {
    now: place.now,
    history: page.history,
    push,
    replace,
    goBack: oneStepBack(place.now, page.history),
  };
  return {
    now: place.now,
    watch: place.watch,
    open: goTo,
    openNew: () => {
      goTo();
    },
    back: () => {
      if (!place.now().isChat) return;
      if (page.history.state === fromList) page.history.back();
      else replace(null, { isChat: false });
    },
    ...detailsSteps(steps),
    ...settingsSteps(steps),
  };
};
