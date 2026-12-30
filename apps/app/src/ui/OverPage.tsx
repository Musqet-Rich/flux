import type { ReactElement } from 'react';

import { useDetails } from '../hooks/useDetails.ts';
import { useDropGuard } from '../hooks/useDropGuard.ts';
import type { InboxView } from '../hooks/useInbox.ts';
import type { AppParts } from '../page/app-parts.ts';
import { DetailsWindow } from './DetailsWindow.tsx';
import { Toast } from './Toast.tsx';
import { Windows } from './Windows.tsx';

// What lies over the page. It is not in it, as a swipe there is not for the page.
export const OverPage = ({
  parts,
  view: { found, release },
}: {
  parts: AppParts;
  view: Pick<InboxView, 'found' | 'release'>;
}): ReactElement => {
  const { isShown, isBeside } = useDetails(parts);
  useDropGuard();
  return (
    <>
      {isShown && !isBeside && found !== undefined ? (
        <DetailsWindow key={found.row.session} {...{ parts, found }} released={release} />
      ) : (
        <Toast places={parts.places} />
      )}
      <Windows {...{ parts }} />
    </>
  );
};
