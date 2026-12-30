import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { SearchWindow } from './SearchWindow.tsx';
import { SettingsWindow } from './SettingsWindow.tsx';
import { TeamAsked } from './TeamAsked.tsx';

// Those that can be open on any screen.
export const Windows = ({ parts }: { parts: AppParts }): ReactElement => {
  const { settings, isSearch } = useWatched(parts.navigation);
  return (
    <>
      <TeamAsked {...{ parts }} />
      {settings === undefined ? null : <SettingsWindow {...{ parts }} page={settings.page} />}
      {isSearch === true ? <SearchWindow parts={parts} /> : null}
    </>
  );
};
