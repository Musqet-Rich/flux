import type { ReactElement } from 'react';
import { useContext } from 'react';

import type { ChatItem } from '../chat/chat-item.ts';
import { replyTo } from '../chat/reply-to.ts';
import type { WholeText } from '../hooks/useWholeText.ts';
import { copyStops } from '../page/copy-stops.ts';
import { replyContext } from '../page/reply-context.ts';
import { CopyMessage } from './CopyMessage.tsx';
import { Icon } from './Icon.tsx';

interface Props {
  item: ChatItem;
  whole: WholeText;
}

// What can be done with a message, in a row of its own below it. Each button in it is in the one stop for Tab
// that copying in a message has (`copy-stops.ts`). What a message answers is another, as a link is.
export const MessageRow = ({ item, whole }: Props): ReactElement | null => {
  const reply = useContext(replyContext);
  const to = reply && replyTo(item);
  if (whole.text === '' && to === undefined) return null;
  return (
    <div ref={copyStops.row} className="does">
      {whole.text === '' ? null : <CopyMessage all={whole.all} />}
      {to === undefined ? null : (
        <button
          type="button"
          className="ico"
          aria-label="Reply"
          title="Reply"
          onClick={() => {
            reply?.(to);
          }}
        >
          <Icon name="reply" />
        </button>
      )}
    </div>
  );
};
