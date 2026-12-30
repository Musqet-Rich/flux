import type { ReactElement } from 'react';
import { useState } from 'react';

import type { FolderProps } from './OneFolder.tsx';
import { OneFolder } from './OneFolder.tsx';

interface Props extends FolderProps {
  // What the folder of the session is called.
  name: string;
}

// What is in the folder of a session, one folder at a time.
export const FolderFiles = ({ name, ...props }: Props): ReactElement => {
  const [place, setPlace] = useState<{ path: string; from?: string | undefined }>({ path: '' });
  return (
    <section>
      <h3>
        In <bdi>{name}</bdi>
      </h3>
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
    </section>
  );
};
