import type { RefObject } from 'react';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ReadPart, SoFar } from '../files/file-so-far.ts';
import { fileSoFar } from '../files/file-so-far.ts';
import type { WhyNot } from './useReading.ts';
import { whyNot } from '../details/why-not.ts';

interface Got {
  isLoading: boolean;
  said?: SoFar | undefined;
  why?: WhyNot | undefined;
  // It has changed since on its box.
  isOld: boolean;
}

export interface OpenedFile extends Got {
  // Reads it anew.
  again: () => void;
  // Adds the next part.
  more: () => void;
  // All of it, or nothing if that cannot be had. What is shown stays as it is: a page with 20 MB of text
  // in it would stand still. The same function for as long as it is the same file.
  whole: () => Promise<Blob | undefined>;
}

interface Doing {
  got: Got;
  // As it is by now, also between two drawings.
  here: RefObject<SoFar | undefined>;
  // Takes in what comes of it, unless it is not shown any more.
  take: (step: () => Promise<Partial<Got>>) => Promise<void>;
}

const useDoing = (handed: SoFar | undefined): Doing => {
  const [got, setGot] = useState<Got>({
    isLoading: handed === undefined,
    said: handed,
    isOld: false,
  });
  const here = useRef(handed);
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  const take = useCallback<Doing['take']>(async (step) => {
    setGot((before) => ({ ...before, isLoading: true }));
    try {
      const news = await step();
      if (!isShown.current) return;
      here.current = news.said ?? here.current;
      setGot((before) => ({ ...before, why: undefined, ...news, isLoading: false }));
    } catch (error) {
      setGot((before) => ({ ...before, isLoading: false, why: whyNot(error) }));
    }
  }, []);
  return { got, here, take };
};

// A file as far as somebody has read it. It stays as it is while it is read: whenever `when` is
// another, it is only asked whether it has changed.
// `read` stays the same function: whoever shows another file starts anew. `handed`: what is here of it
// already, and stays the same too.
export const useOpenedFile = (read: ReadPart, when: string, handed?: SoFar): OpenedFile => {
  const { got, here, take } = useDoing(handed);
  const asked = useRef(when);
  // As it was when all of it was asked for.
  const all = useRef<SoFar | undefined>(undefined);
  const again = useCallback(
    () =>
      take(async () => {
        const said = await fileSoFar.start(read);
        all.current = undefined;
        return { said, isOld: false };
      }),
    [read, take],
  );
  useEffect(() => {
    if (handed === undefined) void again();
  }, [again, handed]);
  useEffect(() => {
    const { current: file } = here;
    if (asked.current === when || file === undefined) return;
    asked.current = when;
    void take(async () => ({ isOld: !(await fileSoFar.isSame(read, file)) }));
  }, [read, when, here, take]);
  const whole = useCallback(async () => {
    const { current: file } = here;
    if (file !== undefined) {
      await take(async () => {
        const now = await fileSoFar.all(read, all.current ?? file);
        all.current = now;
        return fileSoFar.isStill(file, now) ? {} : { isOld: true };
      });
    }
    return all.current && new Blob([...all.current.parts]);
  }, [read, here, take]);
  return {
    ...got,
    again: () => void again(),
    more: () => {
      const { current: file } = here;
      if (file === undefined || got.isLoading) return;
      void take(async () => {
        const said = await fileSoFar.more(read, file);
        return said === undefined ? { isOld: true } : { said };
      });
    },
    whole,
  };
};
