import type { ReactElement } from 'react';

import { taskStop } from '../details/task-stop.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { BackgroundItem } from './BackgroundItem.tsx';
import { Fold } from './Fold.tsx';

interface Props {
  parts: AppParts;
  found: FoundSession;
  isAwake: boolean | undefined;
}

// What the agent left running: its subagents, and everything else.
export const BackgroundFolds = ({ parts, found: { row }, isAwake }: Props): ReactElement => {
  const { actions, clock, connection } = parts;
  const commands = useWatched(connection.commands);
  const isUp = useWatched(connection).state === 'ready';
  const now = useWatched(clock);
  const { session, state } = row;
  const all = state?.background ?? [];
  const groups = [
    { name: 'Subagents', work: all.filter(({ sort }) => sort === 'agent') },
    { name: 'Processes', work: all.filter(({ sort }) => sort !== 'agent') },
  ];
  // The time of a command is over by our own clock.
  const where = { isUp, isAwake, now: now - clock.ahead() };
  return (
    <>
      {groups
        .filter(({ work }) => work.length > 0)
        .map(({ name, work }) => (
          <Fold key={name} {...{ parts, name }} about={String(work.length)}>
            <ul className="work">
              {work.map((one) => (
                <BackgroundItem
                  key={one.id}
                  {...{ work: one, now }}
                  stop={taskStop(commands, { session, task: one.id }, where)}
                  press={() => {
                    actions.stopTask(session, one.id);
                  }}
                />
              ))}
            </ul>
          </Fold>
        ))}
    </>
  );
};
