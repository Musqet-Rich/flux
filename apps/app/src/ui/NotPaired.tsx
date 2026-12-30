import type { ReactElement, ReactNode } from 'react';

import { FirstScreen } from './FirstScreen.tsx';
import { LinkField } from './LinkField.tsx';
import { NewLink } from './NewLink.tsx';

interface Props {
  // Why not.
  children: ReactNode;
  // Another link, put in the field for it.
  take: (text: string) => boolean;
  goBack: ReactNode;
}

// The end of a pairing that came to nothing. A link works once, so the next try begins with a new
// one, and an app on a home screen has only the field for it.
export const NotPaired = ({ children, take, goBack }: Props): ReactElement => (
  <FirstScreen
    title="Not paired"
    actions={
      <>
        <LinkField take={take} />
        {goBack}
      </>
    }
  >
    {children}
    <p>To try again you need a new link:</p>
    <NewLink />
  </FirstScreen>
);
