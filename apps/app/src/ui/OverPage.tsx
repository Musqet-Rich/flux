import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { SettingsWindow } from './SettingsWindow.tsx';
import { Toast } from './Toast.tsx';

// What lies over the page. It is not in it, as a swipe there is not for the page.
export const OverPage = ({ parts }: { parts: AppParts }): ReactElement => {
  const { settings } = useWatched(parts.navigation);
  return (
    <>
      <Toast places={parts.places} />
      {settings === undefined ? null : <SettingsWindow {...{ parts }} page={settings.page} />}
    </>
  );
};
