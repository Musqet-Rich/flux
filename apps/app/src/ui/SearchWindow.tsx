import type { ReactElement } from 'react';

import { useArrowKeys } from '../hooks/useArrowKeys.ts';
import { useSearch } from '../hooks/useSearch.ts';
import { useWindow } from '../hooks/useWindow.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { SearchRow } from '../search/search-rows.ts';
import { SearchField } from './SearchField.tsx';
import { SearchRows } from './SearchRows.tsx';
import { settingsPages } from './settings-pages.ts';

// One field for sessions, what was said in them, and the settings. What is typed is kept nowhere.
export const SearchWindow = ({ parts }: { parts: AppParts }): ReactElement => {
  const { navigation, sought } = parts;
  const element = useWindow('[data-focus="search"]');
  useArrowKeys(element);
  const { typed, type, rows, says } = useSearch(parts, settingsPages);

  const open = ({ goal }: SearchRow): void => {
    navigation.leaveSearch(() => {
      if (goal.to === 'settings') {
        navigation.openSettings(goal.page);
        return;
      }
      navigation.open(goal.session);
      if (goal.place !== undefined) sought.to(goal.place);
    });
  };

  return (
    <dialog
      ref={element}
      className="search"
      aria-label="Search"
      closedby="any"
      onCancel={(event) => {
        // The address says whether it is open.
        event.preventDefault();
        navigation.closeSearch();
      }}
      onClose={navigation.closeSearch}
    >
      <SearchField
        {...{ typed, type }}
        enter={() => {
          const [first] = rows;
          if (first !== undefined) open(first);
        }}
        close={navigation.closeSearch}
      />
      <SearchRows {...{ rows, open }} />
      <output className="small muted">{says}</output>
    </dialog>
  );
};
