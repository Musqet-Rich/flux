import type { ReactElement } from 'react';

import { contextNow } from '../details/context-now.ts';
import { useSettledTap } from '../hooks/useSettledTap.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { AnswerButton } from './AnswerButton.tsx';

interface Props {
  parts: Pick<AppParts, 'actions'>;
  found: Pick<FoundSession, 'row'>;
  // It was answered, either way.
  over: () => void;
}

const why = (row: FoundSession['row']): string | undefined => {
  if (contextNow.isEmpty(row)) return 'There is nothing to clear: the agent has read nothing yet.';
  if (!contextNow.isAtWork(row)) return undefined;
  return 'The context cannot be cleared while something of this session runs. Stop it first, or wait until it is done.';
};

// Asked before a clear, as nothing brings back what the agent knew. While it is not possible it says
// why instead.
export const ClearQuestion = ({
  parts: { actions },
  found: { row },
  over,
}: Props): ReactElement => {
  const not = why(row);
  // A turn can end under a finger that is on "Go back", and then "Yes" is in its place.
  const { take, hears } = useSettledTap(not ?? '');
  return (
    <>
      <p role="alert">
        {not ?? (
          <>
            <b>Clear the context?</b> The agent begins anew and knows nothing of this chat any more.
            You still see the chat, and its files stay as they are. This cannot be undone.
          </>
        )}
      </p>
      <div className="acts" {...hears}>
        {not === undefined ? (
          <AnswerButton
            label="Yes, clear it"
            choose={() => {
              take(() => {
                actions.clear(row.session);
                over();
              });
            }}
          />
        ) : null}
        <AnswerButton label="Go back" choose={over} />
      </div>
    </>
  );
};
