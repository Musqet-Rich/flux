import type { ReactElement } from 'react';

import { useDetails } from '../hooks/useDetails.ts';
import type { InboxView } from '../hooks/useInbox.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { Beside } from './Beside.tsx';
import { DetailsAside } from './DetailsAside.tsx';
import { InboxScreen } from './InboxScreen.tsx';

// The list on the left, the open session beside it, and its details beside that where there is
// room. On a phone one of the first two at a time.
export const Screens = ({ parts, view }: { parts: AppParts; view: InboxView }): ReactElement => {
  const { session, isChat } = useWatched(parts.navigation);
  const isPhone = useWatched(parts.isPhone);
  const details = useDetails(parts);
  const { found, release } = view;
  const isBeside = details.isBeside && details.isShown && found !== undefined;
  // The details lie over the chat.
  const isCovered = isBeside && details.isBig;
  // Over the chat they hide all of it on a phone, and elsewhere when they are big.
  const isHidden = details.isShown && found !== undefined && (details.isBig || isPhone);
  const isShown = (isChat || !isPhone) && !isHidden;
  const look = isBeside ? ` beside${isCovered ? ' big' : ''}` : '';
  return (
    <div className={`screens${isChat ? ' chat' : ''}${look}`}>
      <nav className="left" aria-label="Inbox" inert={isPhone && isChat}>
        <InboxScreen
          {...{ parts, view }}
          current={session}
          shown={isShown ? found?.row.session : undefined}
        />
      </nav>
      <main className="mid" aria-label="Conversation" inert={(isPhone && !isChat) || isCovered}>
        <Beside {...{ parts, view, session, isShown }} />
      </main>
      {isBeside ? (
        <DetailsAside key={found.row.session} {...{ parts, found }} released={release} />
      ) : null}
    </div>
  );
};
