import type { ReactElement } from 'react';

import { useDetails } from '../hooks/useDetails.ts';
import { useDropGuard } from '../hooks/useDropGuard.ts';
import type { InboxView } from '../hooks/useInbox.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { DetailsWindow } from './DetailsWindow.tsx';
import { SearchWindow } from './SearchWindow.tsx';
import { SettingsWindow } from './SettingsWindow.tsx';
import { Toast } from './Toast.tsx';

// What lies over the page. It is not in it, as a swipe there is not for the page.
export const OverPage = ({
  parts,
  view: { found, release },
}: {
  parts: AppParts;
  view: Pick<InboxView, 'found' | 'release'>;
}): ReactElement => {
  const { settings, isSearch } = useWatched(parts.navigation);
  const { isShown, isBeside } = useDetails(parts);
  useDropGuard();
  return (
    <>
      {isShown && !isBeside && found !== undefined ? (
        <DetailsWindow key={found.row.session} {...{ parts, found }} released={release} />
      ) : (
        <Toast places={parts.places} />
      )}
      {settings === undefined ? null : <SettingsWindow {...{ parts }} page={settings.page} />}
      {isSearch === true ? <SearchWindow parts={parts} /> : null}
    </>
  );
};
