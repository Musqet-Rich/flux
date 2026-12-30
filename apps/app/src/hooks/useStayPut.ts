import type { RefObject } from 'react';
import { useEffect } from 'react';

import { jumpKeys } from '../page/jump-keys.ts';
import { ownPress } from '../page/own-press.ts';
import { stayPut } from '../page/stay-put.ts';

// `stayPut`, `ownPress` and `jumpKeys` for as long as both are on the page.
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
  useEffect(() => (column.current === null ? undefined : ownPress(column.current)), [column]);
  useEffect(() => (box.current === null ? undefined : jumpKeys(box.current)), [box]);
};
