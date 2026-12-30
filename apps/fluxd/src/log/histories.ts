import { ids } from '@flux/protocol';

import type { Facts } from './facts.ts';
import type { LogFile } from './log-file.ts';
import { stored } from './stored.ts';

export interface Histories {
  // The ids by which the agents of this box may have kept a history of a session: what the session is
  // called by, and one for each time its context was cleared (4-session-life, 3.10). None if this box
  // was never its owner, as others can write what they like in their own sessions, and none that
  // another session of this box goes by. Notes say it, so to be asked before `erase`.
  histories: (session: string) => string[];
}

const ownId = (session: string): string => session.slice(ids.boxOf(session).length + 1);

// The id that a note or a state gives, if it gives one that can be the name of a history.
const idIn = (value: unknown): string[] => {
  const id: unknown =
    typeof value === 'object' && value !== null && 'id' in value ? value.id : value;
  return typeof id === 'string' && ids.isRandom(id) ? [id] : [];
};
const given = (body: unknown): string[] =>
  typeof body === 'object' && body !== null && 'history' in body ? idIn(body.history) : [];

export const histories = (
  file: LogFile,
  { inForce }: Pick<Facts, 'inForce'>,
  box: string,
): Histories => {
  const wasOurs = (session: string): boolean =>
    ids.boxOf(session) === box ||
    file.sql('SELECT 1 FROM d_owners WHERE session = ? AND box = ?').get(session, box) !==
      undefined;

  // Also what a box wrote when it did not know yet that another one had taken the session over. A
  // limited member has notes only in sessions of its own.
  const inNotes = (session: string): string[] =>
    file
      .sql(
        `SELECT log, seq, text FROM d_facts JOIN entries USING (log, seq)
         WHERE session = ? AND kind = 'note' AND understood = 1 ORDER BY stamp, log, seq`,
      )
      .all(session)
      .flatMap((row) => given(stored.sound(row).body));

  const ofOthers = (session: string): Set<string> => {
    const used = new Set<string>();
    for (const { session: other = session, body } of inForce('session.state')) {
      if (other === session || !wasOurs(other)) continue;
      for (const id of [ownId(other), ...inNotes(other), ...given(body)]) used.add(id);
    }
    return used;
  };

  return {
    histories: (session) => {
      if (!wasOurs(session)) return [];
      const states = inForce('session.state', session).flatMap(({ body }) => given(body));
      const all = new Set([ownId(session), ...inNotes(session), ...states]);
      const others = ofOthers(session);
      return [...all].filter((id) => !others.has(id));
    },
  };
};
