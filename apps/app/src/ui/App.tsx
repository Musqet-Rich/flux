import type { ReactElement } from 'react';
import { useRef } from 'react';

import { useInbox } from '../hooks/useInbox.ts';
import { useScreenFocus } from '../hooks/useScreenFocus.ts';
import { useSwipe } from '../hooks/useSwipe.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Banner } from './Banner.tsx';
import { ChatScreen } from './ChatScreen.tsx';
import { InboxScreen } from './InboxScreen.tsx';
import { Toast } from './Toast.tsx';

// The whole page: the list on the left and the open session beside it, or on a phone one of the
// two at a time.
export const App = ({ parts }: { parts: AppParts }): ReactElement => {
  const { connection, navigation, places } = parts;
  const { session, isChat } = useWatched(navigation);
  const isPhone = useWatched(parts.isPhone);
  // A phone that shows the list has no chat on screen that must not jump.
  const view = useInbox(parts, session, isPhone && !isChat ? undefined : session);
  const { now, text, found, missing, release } = view;
  const isShown = isChat || !isPhone;
  const visible = useWatched(parts.visible);
  const mode = useWatched(parts.mode);
  const page = useRef<HTMLDivElement>(null);
  useScreenFocus(page, { isPhone, isChat });
  const swipe = useSwipe((direction) => {
    if (!isPhone) return;
    if (direction === 'right') navigation.back();
    else if (session !== undefined && !isChat) navigation.open(session);
  });

  return (
    <div className="page" ref={page} style={visible ?? undefined} {...swipe}>
      <h1 className="unseen">Flux</h1>
      <Banner banner={text.banner} tryNow={connection.tryNow} />
      <div className={`screens${isChat ? ' chat' : ''}`}>
        <nav className="left" aria-label="Inbox" inert={isPhone && isChat}>
          <InboxScreen
            {...{ parts, view }}
            current={session}
            shown={isShown ? found?.row.session : undefined}
          />
        </nav>
        <main className="mid" aria-label="Conversation" inert={isPhone && !isChat}>
          <ChatScreen
            {...{ parts, found, missing, isShown, now, mode }}
            isOpen={session !== undefined}
            released={release}
          />
        </main>
      </div>
      <Toast places={places} />
    </div>
  );
};
