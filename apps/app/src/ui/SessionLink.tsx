import type { ReactElement } from 'react';

import type { AppParts } from '../page/app-parts.ts';

interface Props {
  parts: Pick<AppParts, 'navigation'>;
  session: string;
  // Missing if it is not here.
  title: string | undefined;
  // What is said in place of that.
  instead: string;
}

// What a session is called. It opens at a press.
export const SessionLink = ({ parts, session, title, instead }: Props): ReactElement => {
  if (title === undefined) return <span>{instead}</span>;
  return (
    <button
      type="button"
      className="go"
      dir="auto"
      onClick={() => {
        parts.navigation.open(session);
      }}
    >
      {title}
    </button>
  );
};
