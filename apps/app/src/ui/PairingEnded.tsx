import type { ReactElement, ReactNode } from 'react';

import type { PairingEnd } from '../pair/pairing-state.ts';
import { whyEnded } from '../pair/why-ended.ts';
import { FirstScreen } from './FirstScreen.tsx';
import { LinkField } from './LinkField.tsx';
import { NewLink } from './NewLink.tsx';

interface Props {
  why: PairingEnd;
  // Another link, put in the field for it.
  take: (text: string) => boolean;
  goBack: ReactNode;
}

// A link works once, so the next try begins with a new one.
export const PairingEnded = ({ why, take, goBack }: Props): ReactElement => (
  <FirstScreen
    title="Not paired"
    actions={
      <>
        <LinkField take={take} />
        {goBack}
      </>
    }
  >
    <p>{whyEnded[why]}</p>
    <p>To try again you need a new link:</p>
    <NewLink />
  </FirstScreen>
);
