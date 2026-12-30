import type { ReactElement } from 'react';

import type { FolderProps } from './OneFolder.tsx';
import { PlaceInFolder } from './PlaceInFolder.tsx';

interface Props extends FolderProps {
  // What the folder of the session is called.
  name: string;
}

// What is in the folder of a session, one folder at a time.
export const FolderFiles = ({ name, ...props }: Props): ReactElement => (
  <section>
    <h3>
      In <bdi>{name}</bdi>
    </h3>
    <PlaceInFolder {...props} />
  </section>
);
