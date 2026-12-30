import type { ReactElement } from 'react';
import { useEffect, useState } from 'react';

import { pictureKind } from '../files/picture-kind.ts';
import type { OpenedFile } from '../hooks/useOpenedFile.ts';
import { PictureView } from './PictureView.tsx';

interface Props {
  name: string;
  parts: readonly Uint8Array<ArrayBuffer>[];
  reading: Pick<OpenedFile, 'isLoading' | 'whole'>;
  save: () => void;
}

// A picture, once all of it is here. It opens in full.
export const PictureFile = ({ name, parts, reading, save }: Props): ReactElement => {
  const { isLoading, whole } = reading;
  const [address, setAddress] = useState<string>();
  useEffect(() => {
    let isShown = true;
    const made: string[] = [];
    const show = async (): Promise<void> => {
      const blob = await whole();
      const type = parts[0] && pictureKind(parts[0]);
      if (!isShown || blob === undefined || type === undefined) return;
      const next = URL.createObjectURL(new Blob([blob], { type }));
      made.push(next);
      setAddress(next);
    };
    void show();
    // Or the browser would keep it for as long as the page is open.
    return () => {
      isShown = false;
      for (const one of made) URL.revokeObjectURL(one);
    };
  }, [parts, whole]);
  if (address !== undefined) return <PictureView {...{ name, address, save }} />;
  return (
    <p className="muted">{isLoading ? 'Loading the picture.' : 'The picture is not all here.'}</p>
  );
};
