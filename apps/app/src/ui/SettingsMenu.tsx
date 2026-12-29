import type { ReactElement } from 'react';

import { Icon } from './Icon.tsx';
import { settingsPages } from './settings-pages.ts';

interface Props {
  // The page that is beside it.
  current: string | undefined;
  open: (page: string) => void;
}

export const SettingsMenu = ({ current, open }: Props): ReactElement => (
  <nav className="scroll" aria-label="Settings pages">
    <ul>
      {settingsPages.map(({ id, name, icon }) => (
        <li key={id}>
          <button
            type="button"
            data-page={id}
            aria-current={id === current ? 'page' : undefined}
            onClick={() => {
              open(id);
            }}
          >
            <Icon name={icon} />
            <span className="grow">{name}</span>
          </button>
        </li>
      ))}
    </ul>
  </nav>
);
