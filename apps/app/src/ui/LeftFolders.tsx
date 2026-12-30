import type { ReactElement } from 'react';

import { useLeftFolders } from '../hooks/useLeftFolders.ts';
import type { AppParts } from '../page/app-parts.ts';
import { memberRows } from '../page/member-rows.ts';

interface Props {
  parts: AppParts;
  box: string;
  now: number;
}

// What sessions that are gone have left on a box. Flux does not remove it, as there may be work in it.
export const LeftFolders = ({ parts, box, now }: Props): ReactElement | null => {
  const folders = useLeftFolders(parts, box);
  if (folders.length === 0) return null;
  return (
    <div className="left-folders small">
      <p>Left on this computer. Look inside before you remove it yourself.</p>
      <ul>
        {folders.map(({ path, since }) => (
          <li key={path}>
            <code>{path}</code> <span className="muted">{memberRows.agoText(since, now)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
};
