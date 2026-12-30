import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

// Gives a field the focus the first time it is wanted, and never again: later the operator may be
// writing somewhere else.
export const useFocusOnce = (
  field: RefObject<HTMLTextAreaElement | null>,
  isWanted: boolean,
): void => {
  const isDone = useRef(false);
  useEffect(() => {
    if (!isWanted || isDone.current) return;
    isDone.current = true;
    field.current?.focus();
  }, [field, isWanted]);
};
