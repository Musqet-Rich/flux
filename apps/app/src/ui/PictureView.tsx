import type { ReactElement } from 'react';
import { useState } from 'react';

import { PictureWindow } from './PictureWindow.tsx';

interface Props {
  name: string;
  address: string;
  save: () => void;
}

// A picture of a message, small. It opens in full.
export const PictureView = ({ name, address, save }: Props): ReactElement => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <div className="pic">
      <button
        type="button"
        aria-label={`Open ${name}`}
        onClick={() => {
          setIsOpen(true);
        }}
      >
        <img src={address} alt={name} />
      </button>
      {isOpen ? (
        <PictureWindow
          {...{ name, address, save }}
          close={() => {
            setIsOpen(false);
          }}
        />
      ) : null}
    </div>
  );
};
