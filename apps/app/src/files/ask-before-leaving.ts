import type { Watched } from '../connection/watched.ts';

// Something that is lost, or goes no further, if the page goes while it is busy.
export interface OnItsWay extends Pick<Watched<unknown>, 'watch'> {
  readonly isBusy: boolean;
}

const ask = (event: Event): void => {
  event.preventDefault();
};

// Has the browser ask before the page is closed or loaded again while any of these is busy. Listens
// only that long: some browsers keep a page that listens less well for a return to it.
export const askBeforeLeaving = (page: Window, all: readonly OnItsWay[]): void => {
  const look = (): void => {
    if (all.some(({ isBusy }) => isBusy)) page.addEventListener('beforeunload', ask);
    else page.removeEventListener('beforeunload', ask);
  };
  for (const { watch } of all) watch(look);
};
