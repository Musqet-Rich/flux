import type { RefObject } from 'react';
import { useEffect } from 'react';

import { jumpKeys } from '../page/jump-keys.ts';
import { stayPut } from '../page/stay-put.ts';

// `stayPut` and `jumpKeys` for as long as both are on the page.
export const useStayPut = (
  box: RefObject<HTMLElement | null>,
  column: RefObject<HTMLElement | null>,
  nearStart: () => void,
): void => {
  useEffect(
    () =>
      box.current === null || column.current === null
        ? undefined
        : stayPut(box.current, column.current, nearStart),
    [box, column, nearStart],
  );
  useEffect(() => (box.current === null ? undefined : jumpKeys(box.current)), [box]);
};
