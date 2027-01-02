import type { ReactElement, RefObject } from 'react';

import { useReplying } from '../hooks/useReplying.ts';
import { replyContext } from '../page/reply-context.ts';
import type { ChatColumnProps } from './ChatColumn.tsx';
import { ChatColumn } from './ChatColumn.tsx';
import { KeptSteps } from './KeptSteps.tsx';
import { RowFocus } from './RowFocus.tsx';

interface Props extends ChatColumnProps {
  // What scrolls, all that is in it, and the field to write in.
  box: RefObject<HTMLDivElement | null>;
  column: RefObject<HTMLDivElement | null>;
  field: RefObject<HTMLTextAreaElement | null>;
  leftOver: () => void;
}

// Where a chat scrolls.
export const ChatMessages = ({ box, column, field, leftOver, ...all }: Props): ReactElement => {
  const reply = useReplying(all.parts, all.found, field);
  return (
    // A box that scrolls has to be reached with the keyboard, which not every browser sees to.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
    <section className="msgs" ref={box} aria-label="Messages" tabIndex={0}>
      <div className="col" ref={column} data-rows="chat">
        <RowFocus rows="chat" otherwise={leftOver}>
          <replyContext.Provider value={reply}>
            <KeptSteps>
              <ChatColumn {...all} />
            </KeptSteps>
          </replyContext.Provider>
        </RowFocus>
      </div>
    </section>
  );
};
