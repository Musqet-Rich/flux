import type { Reply } from '@flux/protocol';
import { isAgentCommand } from '@flux/protocol';
import type { ReactElement } from 'react';

import type { Names } from '../chat/name-text.ts';
import type { Watched } from '../connection/watched.ts';
import { useWatched } from '../hooks/useWatched.ts';
import { Icon } from './Icon.tsx';
import { ReplyWords } from './ReplyWords.tsx';

interface Props {
  id: string;
  reply: Reply;
  names: Names;
  draft: Watched<string>;
  // Its box would refuse a message with a quote.
  isTooOld: boolean;
  remove: () => void;
}

const noteOf = (text: string, isTooOld: boolean): string | null => {
  if (isAgentCommand(text)) {
    return 'This is a command, so it goes alone. The quote stays here for your next message.';
  }
  return isTooOld ? 'Flux on this box is too old for quotes. Remove the quote to send this.' : null;
};

// In the message box: what the next message answers.
export const ChosenReply = (props: Props): ReactElement => {
  const { id, reply, names, draft, isTooOld, remove } = props;
  return (
    <div className="answers">
      <div id={id} className="reply small">
        <ReplyWords {...{ reply, names }} />
        <output>{noteOf(useWatched(draft), isTooOld)}</output>
      </div>
      <button type="button" className="ico" aria-label="Remove the quote" onClick={remove}>
        <Icon name="cross" />
      </button>
    </div>
  );
};
