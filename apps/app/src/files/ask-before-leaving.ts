import type { Uploads } from './uploads.ts';

const ask = (event: Event): void => {
  event.preventDefault();
};

// Has the browser ask before the page is closed or loaded again while files are on their way, as
// they go no further without it. Listens only that long: some browsers keep a page that listens less
// well for a return to it.
export const askBeforeLeaving = (
  page: Window,
  uploads: Pick<Uploads, 'watch' | 'isBusy'>,
): void => {
  uploads.watch(() => {
    if (uploads.isBusy) page.addEventListener('beforeunload', ask);
    else page.removeEventListener('beforeunload', ask);
  });
};
