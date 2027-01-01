import type { ReactElement } from 'react';

import type { SearchRow } from '../search/search-rows.ts';
import type { IconName } from './Icon.tsx';
import { Icon } from './Icon.tsx';
import { Marked } from './Marked.tsx';
import { settingsPages } from './settings-pages.ts';

interface Props {
  rows: readonly SearchRow[];
  open: (row: SearchRow) => void;
}

const iconOf = ({ goal }: SearchRow): IconName =>
  goal.to === 'session'
    ? 'chat'
    : (settingsPages.find(({ id }) => id === goal.page)?.icon ?? 'gear');
const groups = ['Sessions', 'Messages', 'Settings'] as const;

// What was found, in its groups. The first of all is the one that Enter opens from the field.
export const SearchRows = ({ rows, open }: Props): ReactElement => (
  <div className="scroll">
    {groups.map((group) => {
      const own = rows.filter((row) => row.group === group);
      return own.length === 0 ? null : (
        <section key={group} aria-label={group}>
          <h3 className="small muted">{group}</h3>
          <ul>
            {own.map((row) => (
              <li key={row.id}>
                <button
                  type="button"
                  className={row === rows[0] ? 'res enters' : 'res'}
                  onClick={() => {
                    open(row);
                  }}
                >
                  <Icon name={iconOf(row)} />
                  <span className="grow">
                    <span className="says" dir="auto">
                      <Marked text={row.text} found={row.found} />
                    </span>
                    {row.about === undefined ? null : (
                      <span className="ell small muted" dir="auto">
                        {row.about}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      );
    })}
  </div>
);
