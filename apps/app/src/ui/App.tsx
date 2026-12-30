import type { ReactElement } from 'react';
import { useRef } from 'react';

import { useInbox } from '../hooks/useInbox.ts';
import { useSearchKey } from '../hooks/useSearchKey.ts';
import { useScreenFocus } from '../hooks/useScreenFocus.ts';
import { useSwipe } from '../hooks/useSwipe.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { OverPage } from './OverPage.tsx';
import { PageTop } from './PageTop.tsx';
import { Screens } from './Screens.tsx';

// The whole page: its screens, and what lies over them.
export const App = ({ parts }: { parts: AppParts }): ReactElement => {
  const { navigation } = parts;
  const { session, isChat } = useWatched(navigation);
  const isPhone = useWatched(parts.isPhone);
  // A phone that shows the list has no chat on screen that must not jump.
  const view = useInbox(parts, session, isPhone && !isChat ? undefined : session);
  const visible = useWatched(parts.visible);
  const page = useRef<HTMLDivElement>(null);
  useScreenFocus(page, { isPhone, isChat, session });
  useSearchKey(parts);
  const swipe = useSwipe((direction) => {
    if (!isPhone) return;
    if (direction === 'right') navigation.back();
    else if (session !== undefined && !isChat) navigation.open(session);
  });

  return (
    <>
      <div className="page" ref={page} style={visible ?? undefined} {...swipe}>
        <h1 className="unseen">Flux</h1>
        <PageTop {...{ parts }} banner={view.text.banner} />
        <Screens {...{ parts, view }} />
      </div>
      <OverPage {...{ parts, view }} />
    </>
  );
};
