import type { ReactElement } from 'react';

import { whyWaits } from '../chat/why-waits.ts';
import { useSessionContext } from '../hooks/useSessionContext.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { FoundSession } from '../list/find-session.ts';
import type { AppParts } from '../page/app-parts.ts';
import { ClearContext } from './ClearContext.tsx';
import { FoundSignIns } from './FoundSignIns.tsx';
import { GoOn } from './GoOn.tsx';
import { PickAccount } from './PickAccount.tsx';

export interface WaitsProps {
  parts: Pick<AppParts, 'connection' | 'clock' | 'actions' | 'answers'>;
  found: FoundSession;
  // Whether a message waits or is held.
  hasQueue: boolean;
}

// What the operator has to do before this session goes on. That it waits is read out by the
// heading of the chat.
export const SessionWaits = ({ parts, found, hasQueue }: WaitsProps): ReactElement | null => {
  const { row } = found;
  const { connection, clock } = parts;
  const { clearing } = useSessionContext(parts, found);
  const { values } = useWatched(connection.values);
  const why = whyWaits(row, values, useWatched(clock), hasQueue);
  if (why === undefined) return null;
  const { text, command, accounts = [], canClear = false } = why;
  // It is another question once the session has worked in between.
  const asked = `${row.session} ${String(row.state?.since)}`;
  const signIns = row.state?.why === 'sign_in' ? (row.state.foundSignIns ?? []) : [];
  return (
    <section className="why" aria-label="What it waits for" data-row tabIndex={-1}>
      <p>{text}</p>
      {command === undefined ? null : <code>{command}</code>}
      {signIns.length === 0 ? null : <FoundSignIns {...{ parts, row, asked }} all={signIns} />}
      {canClear ? <ClearContext {...{ parts, found, clearing }} /> : null}
      {accounts.length === 0 ? null : <PickAccount {...{ parts, row, asked }} all={accounts} />}
      <GoOn {...{ parts, row, why }} />
    </section>
  );
};
