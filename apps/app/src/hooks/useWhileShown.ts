import { useCallback, useEffect, useRef } from 'react';

// Gives a signal that is over once the component is gone, so that nothing more is asked for it.
export const useWhileShown = (): (() => AbortSignal | undefined) => {
  const shown = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    const now = new AbortController();
    shown.current = now;
    return () => {
      now.abort();
    };
  }, []);
  return useCallback(() => shown.current?.signal, []);
};
