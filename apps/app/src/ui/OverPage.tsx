import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { DetailsWindow } from './DetailsWindow.tsx';
import { SettingsWindow } from './SettingsWindow.tsx';
import { Toast } from './Toast.tsx';

// What lies over the page. It is not in it, as a swipe there is not for the page.
export const OverPage = ({
  parts,
  found,
}: {
  parts: AppParts;
  // The session that is open, if it is in the list.
  found: FoundSession | undefined;
}): ReactElement => {
  const { settings, isDetails } = useWatched(parts.navigation);
  return (
    <>
      <Toast places={parts.places} />
      {isDetails === true && found !== undefined ? (
        <DetailsWindow key={found.row.session} {...{ parts, found }} />
      ) : null}
      {settings === undefined ? null : <SettingsWindow {...{ parts }} page={settings.page} />}
    </>
  );
};
