import type { ReactElement } from 'react';
import { useEffect, useId } from 'react';

import { useSettingsFocus } from '../hooks/useSettingsFocus.ts';
import { useWatched } from '../hooks/useWatched.ts';
import { useWindow } from '../hooks/useWindow.ts';
import type { AppParts } from '../page/app-parts.ts';
import { SettingsBar } from './SettingsBar.tsx';
import { SettingsMenu } from './SettingsMenu.tsx';
import { settingsPages } from './settings-pages.ts';

interface Props {
  parts: AppParts;
  // The page in the address, if there is one. It may be of a later version.
  page: string | undefined;
}

// The settings, over everything else: a menu and a page beside it, or on a phone one of the two.
export const SettingsWindow = ({ parts, page }: Props): ReactElement => {
  const { changes, navigation } = parts;
  useEffect(() => changes.closed, [changes]);
  const isPhone = useWatched(parts.isPhone);
  const element = useWindow('[data-focus="settings"]');
  const titleId = useId();
  const pageId = useId();
  const chosen = settingsPages.find(({ id }) => id === page);
  // With room for both there is always a page.
  const shown = chosen ?? (isPhone ? undefined : settingsPages[0]);
  const hasMenu = !isPhone || shown === undefined;

  const title = useSettingsFocus(element, shown?.id, isPhone);

  return (
    <dialog
      ref={element}
      className="settings"
      aria-labelledby={titleId}
      onCancel={(event) => {
        // The address says whether it is open.
        event.preventDefault();
        navigation.closeSettings();
      }}
      // A browser can close it without asking, at a second Escape.
      onClose={navigation.closeSettings}
    >
      <SettingsBar
        {...{ title, titleId }}
        text={hasMenu ? 'Settings' : shown.name}
        back={hasMenu ? undefined : navigation.backToMenu}
        close={navigation.closeSettings}
      />
      <div className="parts">
        {hasMenu ? <SettingsMenu current={shown?.id} open={navigation.openSettings} /> : null}
        {shown === undefined ? null : (
          <section className="scroll" aria-labelledby={isPhone ? titleId : pageId}>
            {isPhone ? null : <h3 id={pageId}>{shown.name}</h3>}
            <shown.Page parts={parts} />
          </section>
        )}
      </div>
    </dialog>
  );
};
