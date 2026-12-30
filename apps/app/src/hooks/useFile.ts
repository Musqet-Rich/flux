import { useEffect, useRef, useState } from 'react';

import { AskError } from '../connection/ask-error.ts';
import type { ReadFile } from '../files/file-parts.ts';
import { pictureKind } from '../files/picture-kind.ts';

interface Got {
  state: 'closed' | 'loading' | 'here' | 'failed';
  code?: string | undefined;
  blob?: Blob;
  // The address of it as a picture, if it is one.
  picture?: string;
}

export interface OpenFile extends Got {
  load: () => Promise<Blob | undefined>;
}

// Gives out addresses of pictures, and takes them back when nobody shows them any more, or the
// browser would keep the pictures for as long as the page is open.
const useAddress = (): ((blob: Blob) => string | false) => {
  const given = useRef<{ isShown: boolean; all: string[] }>({ isShown: false, all: [] });
  useEffect(() => {
    const { current } = given;
    current.isShown = true;
    return () => {
      current.isShown = false;
      for (const address of current.all.splice(0)) URL.revokeObjectURL(address);
    };
  }, []);
  return (blob) => {
    if (!given.current.isShown) return false;
    const address = URL.createObjectURL(blob);
    given.current.all.push(address);
    return address;
  };
};

// A file of a message, fetched once somebody asks for it.
export const useFile = (id: string, session: string, readFile: ReadFile): OpenFile => {
  const [got, setGot] = useState<Got>({ state: 'closed' });
  const addressOf = useAddress();
  const load = async (): Promise<Blob | undefined> => {
    if (got.blob !== undefined) return got.blob;
    setGot({ state: 'loading' });
    try {
      const blob = await readFile(id, session);
      const type = pictureKind(new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
      const picture = type !== undefined && addressOf(new Blob([blob], { type }));
      setGot({ state: 'here', blob, ...(typeof picture === 'string' && { picture }) });
      return blob;
    } catch (error) {
      setGot({ state: 'failed', code: error instanceof AskError ? error.code : 'unknown' });
      return undefined;
    }
  };
  return { ...got, load };
};
