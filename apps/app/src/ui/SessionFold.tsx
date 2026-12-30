import type { ReactElement } from 'react';

import { useSessionModel } from '../hooks/useSessionModel.ts';
import type { FoundSession } from '../list/find-session.ts';
import { modelText } from '../model/model-text.ts';
import type { AppParts } from '../page/app-parts.ts';
import { DirectorChoice } from './DirectorChoice.tsx';
import { Fold } from './Fold.tsx';
import { SessionFacts } from './SessionFacts.tsx';
import { Worktree } from './Worktree.tsx';

interface Props {
  parts: AppParts;
  found: FoundSession;
  isAwake: boolean | undefined;
}

// What a session runs on and where, and in short while it is closed.
export const SessionFold = ({ parts, found, isAwake }: Props): ReactElement => {
  const { options, change } = useSessionModel(parts, found);
  const name = options.meant.model?.name ?? change.chosen.model ?? undefined;
  const isOwn = name !== undefined && modelText.isCalledDefault(name);
  const model = isOwn ? "The agent's own model" : name;
  const box = found.box === undefined ? undefined : `on ${found.box}`;
  const about = [model, box].filter((part) => part !== undefined).join(', ');
  return (
    <Fold {...{ parts, about }} name="Session">
      <SessionFacts {...{ parts, found, isAwake }} />
      <DirectorChoice key={`director ${found.row.session}`} {...{ parts, found }} />
      <Worktree key={found.row.session} {...{ parts, found, isAwake }} />
    </Fold>
  );
};
