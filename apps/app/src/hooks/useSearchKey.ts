import { useEffect } from 'react';

import type { AppParts } from '../page/app-parts.ts';
import { searchKey } from '../page/search-key.ts';

// Its key opens the search, and closes it again. Not over another window, which it would leave open
// behind itself.
export const useSearchKey = ({ navigation }: Pick<AppParts, 'navigation'>): void => {
  useEffect(() => {
    const pressed = (event: KeyboardEvent): void => {
      if (!searchKey.is(event, navigator.platform)) return;
      const { isSearch } = navigation.now();
      if (isSearch !== true && document.querySelector('dialog[open]') !== null) return;
      // Browsers have a use of their own for it.
      event.preventDefault();
      if (isSearch === true) navigation.closeSearch();
      else navigation.openSearch();
    };
    window.addEventListener('keydown', pressed);
    return () => {
      window.removeEventListener('keydown', pressed);
    };
  }, [navigation]);
};
