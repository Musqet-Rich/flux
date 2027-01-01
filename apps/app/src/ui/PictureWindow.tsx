import type { ReactElement } from 'react';

import { useWindow } from '../hooks/useWindow.ts';
import { Icon } from './Icon.tsx';

interface Props {
  name: string;
  address: string;
  save: () => void;
  close: () => void;
}

// A picture in full, over everything else.
export const PictureWindow = ({ name, address, save, close }: Props): ReactElement => {
  const element = useWindow('[aria-label="Message"]');
  return (
    <dialog ref={element} className="full" aria-label={name} onClose={close}>
      <div className="bar">
        <bdi className="ell grow">{name}</bdi>
        <button type="button" className="ico" aria-label="Save" onClick={save}>
          <Icon name="save" />
        </button>
        <button type="button" className="ico" aria-label="Close" onClick={close}>
          <Icon name="cross" />
        </button>
      </div>
      {/* Whoever wants to see more of it scrolls. */}
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <section className="scroll" tabIndex={0} aria-label="Picture">
        <img src={address} alt={name} />
      </section>
    </dialog>
  );
};
