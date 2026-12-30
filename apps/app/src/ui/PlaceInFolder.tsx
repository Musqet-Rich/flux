import type { ReactElement } from 'react';
import { useState } from 'react';

import type { FolderProps } from './OneFolder.tsx';
import { OneFolder } from './OneFolder.tsx';

// A folder and those in it, one at a time.
export const PlaceInFolder = (props: FolderProps): ReactElement => {
  const [place, setPlace] = useState<{ path: string; from?: string | undefined }>({ path: '' });
  return (
    <OneFolder
      key={place.path}
      {...props}
      path={place.path}
      from={place.from}
      goTo={(path) => {
        const isUp = path.length < place.path.length;
        setPlace({ path, from: isUp ? place.path : undefined });
      }}
    />
  );
};
