import type { Reply } from '@flux/protocol';
import type { ReactElement } from 'react';

import type { Names } from '../chat/name-text.ts';
import { replyText } from '../chat/reply-text.ts';

// Whom a message answers, and one line of what that one said.
export const ReplyWords = ({ reply, names }: { reply: Reply; names: Names }): ReactElement => {
  const words = replyText.words(reply);
  const whom = `${replyText.whom(reply, names)}${words === '' ? '' : ':'}`;
  return (
    <>
      {/* A session may have a title of any length. What is only said by Flux is shown whole. */}
      {replyText.isGone(reply) ? (
        <span className="muted">{whom}</span>
      ) : (
        <span className="muted ell" title={whom}>
          {whom}
        </span>
      )}{' '}
      {words === '' ? null : (
        <bdi className="ell" title={words}>
          {words}
        </bdi>
      )}
    </>
  );
};
