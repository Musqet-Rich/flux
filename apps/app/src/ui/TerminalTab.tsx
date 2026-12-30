import type { ReactElement } from 'react';

import { useTerminal } from '../hooks/useTerminal.ts';
import type { TabProps } from './DetailsTabs.tsx';
import { Terminal } from './Terminal.tsx';

// The terminal in the folder of a session.
export const TerminalTab = ({ parts, found: { row, box } }: TabProps): ReactElement => {
  const name = box ?? 'This box';
  const place = { box: row.owner, session: row.session };
  const open = useTerminal(parts, place, { name, folder: row.state?.folder });
  return <Terminal {...open} name={name} />;
};
