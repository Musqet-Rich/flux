import type { Reply } from '@flux/protocol';
import type { ReactElement } from 'react';

import type { Names } from '../chat/name-text.ts';
import { replyText } from '../chat/reply-text.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ReplyWords } from './ReplyWords.tsx';

export interface ReplyChipProps {
  reply: Reply;
  names: Names;
  parts: Pick<AppParts, 'sought'>;
}

// On a message: which earlier one it answers, and the way there.
export const ReplyChip = ({ reply, names, parts: { sought } }: ReplyChipProps): ReactElement => {
  useWatched(sought);
  if (replyText.isGone(reply)) {
    return (
      <p className="reply small">
        <ReplyWords {...{ reply, names }} />
      </p>
    );
  }
  // It was pressed then, and keeps the focus.
  const isGone = sought.isGone(reply.entry);
  return (
    <button
      type="button"
      className="reply small"
      aria-disabled={isGone}
      onClick={() => {
        if (!isGone) sought.to(reply.entry);
      }}
    >
      <ReplyWords {...{ reply, names }} />
      {isGone ? <span className="muted">That message is not in this chat any more.</span> : null}
    </button>
  );
};
