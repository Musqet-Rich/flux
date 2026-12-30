import type { ReactElement } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import { Fold } from './Fold.tsx';
import type { FolderProps } from './OneFolder.tsx';
import { PlaceInFolder } from './PlaceInFolder.tsx';

interface Props extends FolderProps {
  parts: Pick<AppParts, 'connection' | 'panel'>;
  box: string;
}

// The folder that the box of a session shares with all its sessions: what every agent there has given the
// person. It is asked for once somebody opens it.
export const SharedFiles = (props: Props): ReactElement => (
  <section>
    <Fold
      parts={props.parts}
      name="Shared files"
      about="All that the agents of this box made for you"
    >
      <PlaceInFolder {...props} />
    </Fold>
  </section>
);
