import { useEffect, useState } from 'react';

import type { ShownFile } from '../files/file-parts.ts';
import type { PutPart } from '../files/uploads.ts';

const every = 10_000;

// How much its box has of a file that this page does not send, in bytes. An empty part only asks. It
// is asked again until all of it is there. Nothing while it is not known, or `isAsked` is not set.
export const useArrived = (
  { id, size }: Pick<ShownFile, 'id' | 'size'>,
  put: PutPart,
  isAsked: boolean,
): number | undefined => {
  const [has, setHas] = useState<number>();
  useEffect(() => {
    let isOver = !isAsked;
    let next: ReturnType<typeof setTimeout> | undefined;
    const ask = async (): Promise<void> => {
      let now: number | undefined;
      try {
        now = (await put({ id, from: 0, data: '', size })).has;
      } catch {
        // It is not known this time.
      }
      if (isOver) return;
      setHas(now);
      if (now !== size) next = setTimeout(() => void ask(), every);
    };
    if (isAsked) void ask();
    return () => {
      isOver = true;
      clearTimeout(next);
    };
  }, [id, size, put, isAsked]);
  return has;
};
