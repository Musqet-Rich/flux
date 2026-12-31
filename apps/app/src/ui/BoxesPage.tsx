import type { ReactElement } from 'react';

import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import type { BoxRow } from '../page/member-rows.ts';
import { memberRows } from '../page/member-rows.ts';
import { removalChoices } from '../page/removal-choices.ts';
import { BoxItem } from './BoxItem.tsx';
import { BoxWorries } from './BoxWorries.tsx';
import { MembersPage } from './MembersPage.tsx';

// Every box, with its name, how it is, and the way to remove it.
export const BoxesPage = ({ parts }: { parts: AppParts }): ReactElement => {
  const { boxes, state } = useWatched(parts.connection.boxes);
  return (
    <MembersPage parts={parts}>
      {(view, remove) => {
        const { members, values } = view;
        const rows = memberRows.boxes(boxes, values, members);
        const mayRemove = ({ box, member }: BoxRow): boolean =>
          member !== undefined && !removalChoices.isLastFull(members ?? [], box);
        return (
          <>
            {rows.length === 0 ? (
              <p className="muted">
                {state === 'ready'
                  ? 'There are no boxes.'
                  : 'Your boxes show here once one can be reached.'}
              </p>
            ) : null}
            <ul>
              {rows.map((row) => (
                <li key={row.box}>
                  <BoxWorries view={view} box={row.box} />
                  <BoxItem
                    {...{ parts, view, row }}
                    remove={
                      mayRemove(row)
                        ? () => {
                            remove(row.box);
                          }
                        : undefined
                    }
                  />
                </li>
              ))}
            </ul>
          </>
        );
      }}
    </MembersPage>
  );
};
