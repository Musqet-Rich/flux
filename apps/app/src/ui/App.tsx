import type { ReactElement } from 'react';
import { useRef } from 'react';

import { useInbox } from '../hooks/useInbox.ts';
import { useScreenFocus } from '../hooks/useScreenFocus.ts';
import { useSwipe } from '../hooks/useSwipe.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Beside } from './Beside.tsx';
import { InboxScreen } from './InboxScreen.tsx';
import { OverPage } from './OverPage.tsx';
import { PageTop } from './PageTop.tsx';

// The whole page: the list on the left and the open session beside it, or on a phone one of the
// two at a time.
export const App = ({ parts }: { parts: AppParts }): ReactElement => {
  const { navigation } = parts;
  const { session, isChat } = useWatched(navigation);
  const isPhone = useWatched(parts.isPhone);
  // A phone that shows the list has no chat on screen that must not jump.
  const view = useInbox(parts, session, isPhone && !isChat ? undefined : session);
  const { text, found } = view;
  const isShown = isChat || !isPhone;
  const visible = useWatched(parts.visible);
  const page = useRef<HTMLDivElement>(null);
  useScreenFocus(page, { isPhone, isChat, session });
  const swipe = useSwipe((direction) => {
    if (!isPhone) return;
    if (direction === 'right') navigation.back();
    else if (session !== undefined && !isChat) navigation.open(session);
  });

  return (
    <>
      <div className="page" ref={page} style={visible ?? undefined} {...swipe}>
        <h1 className="unseen">Flux</h1>
        <PageTop {...{ parts }} banner={text.banner} />
        <div className={`screens${isChat ? ' chat' : ''}`}>
          <nav className="left" aria-label="Inbox" inert={isPhone && isChat}>
            <InboxScreen
              {...{ parts, view }}
              current={session}
              shown={isShown ? found?.row.session : undefined}
            />
          </nav>
          <main className="mid" aria-label="Conversation" inert={isPhone && !isChat}>
            <Beside {...{ parts, view, session, isShown }} />
          </main>
        </div>
      </div>
      <OverPage {...{ parts, found }} />
    </>
  );
};
