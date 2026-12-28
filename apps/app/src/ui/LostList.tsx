import type { ReactElement } from 'react';

import type { Lost } from '../chat/lost-elsewhere.ts';
import { LostItem } from './LostItem.tsx';
import { RowFocus } from './RowFocus.tsx';

interface Props {
  lost: readonly Lost[];
  open: (session: string) => void;
  dismiss: (command: string) => void;
}

const toList = (): void => {
  document.querySelector<HTMLElement>('nav h2')?.focus();
};

// What was asked in another session and did not work. It is here because that session may have been
// left since, or deleted.
export const LostList = ({ lost, open, dismiss }: Props): ReactElement => (
  <RowFocus rows="lost" otherwise={toList}>
    {lost.length === 0 ? null : (
      <ul className="lost" aria-label="Not done" data-rows="lost">
        {lost.map((one) => (
          <LostItem key={one.id} {...{ one, open, dismiss }} />
        ))}
      </ul>
    )}
  </RowFocus>
);
