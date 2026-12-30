import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { searchKey } from '../page/search-key.ts';
import { Icon } from './Icon.tsx';

// The way to the search, above the list.
export const SearchButton = ({
  parts: { navigation, isTouch },
}: {
  parts: Pick<AppParts, 'navigation' | 'isTouch'>;
}): ReactElement => {
  const hasKeys = !useWatched(isTouch);
  return (
    <button
      type="button"
      className="find grow"
      aria-label="Search"
      data-focus="search"
      onClick={navigation.openSearch}
    >
      <Icon name="search" />
      <span className="grow">Search</span>
      {hasKeys ? <kbd className="small muted">{searchKey.name(navigator.platform)}</kbd> : null}
    </button>
  );
};
