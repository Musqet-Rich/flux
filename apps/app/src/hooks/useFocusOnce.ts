import type { RefObject } from 'react';
import { useEffect, useRef } from 'react';

// Gives a field the focus the first time it is wanted, behind what is written there, and never again:
// later the operator may be writing somewhere else.
export const useFocusOnce = (
  field: RefObject<HTMLTextAreaElement | null>,
  isWanted: boolean,
): void => {
  const isDone = useRef(false);
  useEffect(() => {
    if (!isWanted || isDone.current) return;
    isDone.current = true;
    const { current } = field;
    current?.focus();
    current?.setSelectionRange(current.value.length, current.value.length);
  }, [field, isWanted]);
};
