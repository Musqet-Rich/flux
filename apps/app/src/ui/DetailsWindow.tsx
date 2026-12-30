import type { ReactElement } from 'react';
import { useId, useLayoutEffect, useRef } from 'react';

import { useWindow } from '../hooks/useWindow.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { SessionModel } from './SessionModel.tsx';
import { SettingsBar } from './SettingsBar.tsx';

// What there is to know and to change of the session that is open, over its chat.
export const DetailsWindow = ({
  parts,
  found,
}: {
  parts: AppParts;
  found: FoundSession;
}): ReactElement => {
  const { closeDetails } = parts.navigation;
  const element = useWindow('[data-focus="details"]');
  const title = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useLayoutEffect(() => {
    title.current?.focus();
  }, []);
  return (
    <dialog
      ref={element}
      className="settings details"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        closeDetails();
      }}
      onClose={closeDetails}
    >
      <SettingsBar
        {...{ title, titleId }}
        text="Details"
        back={undefined}
        close={closeDetails}
        closeName="Close details"
      />
      <section className="scroll" aria-labelledby={titleId}>
        <SessionModel {...{ parts, found }} />
      </section>
    </dialog>
  );
};
