import type { MouseEvent } from 'react';
import { useContext, useState } from 'react';

import { copyContext } from '../page/copy-context.ts';

export interface Copying {
  // What is copied is on its way.
  isLoading: boolean;
  press: (event: MouseEvent) => void;
}

// For a button that copies a text, which may have to be loaded first. Nothing where a copy cannot be said.
export const useCopying = (text: string | (() => Promise<string>)): Copying | undefined => {
  const copy = useContext(copyContext);
  const [isLoading, setLoading] = useState(false);
  if (copy === undefined) return undefined;
  const start = async (at: Element): Promise<void> => {
    setLoading(typeof text !== 'string');
    await copy(text, at);
    setLoading(false);
  };
  return {
    isLoading,
    press: ({ currentTarget }) => {
      if (!isLoading) void start(currentTarget);
    },
  };
};
