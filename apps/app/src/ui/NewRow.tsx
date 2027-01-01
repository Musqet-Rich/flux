import type { ReactElement, ReactNode } from 'react';

import type { NewView } from '../hooks/useNew.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { BoxMenu } from './BoxMenu.tsx';
import { ModelMenu } from './ModelMenu.tsx';
import { MoreMenu } from './MoreMenu.tsx';
import { RepoMenu } from './RepoMenu.tsx';

interface Props extends Pick<
  NewView,
  'all' | 'meant' | 'folder' | 'repo' | 'wrong' | 'model' | 'isStill'
> {
  parts: Pick<AppParts, 'fresh' | 'isPhone' | 'visible'>;
  // Who pays, if that is as usual.
  children: ReactNode;
}

// What can be chosen for a new session, in one quiet row: where it runs, and on what.
export const NewRow = (props: Props): ReactElement => {
  const { parts, all, meant, folder, repo, wrong, model, isStill, children } = props;
  const { fresh } = parts;
  const isPhone = useWatched(parts.isPhone);
  const frame = { isPhone, isStill, visible: useWatched(parts.visible) };
  // A sheet and a menu open in ways of their own, so none stays open from one to the other.
  return (
    <div key={String(isPhone)} className="quiets" data-kept>
      <div className="quiet-place">
        <BoxMenu {...{ all, meant, fresh, frame }} />
        <RepoMenu {...{ fresh, folder, repo, wrong, frame }} />
      </div>
      {meant === undefined ? null : (
        <div className="quiet-runs">
          <ModelMenu {...{ model, frame }} box={meant.name} />
          <MoreMenu agent={model.tool} team={model.team} box={meant.name} frame={frame}>
            {children}
          </MoreMenu>
        </div>
      )}
    </div>
  );
};
