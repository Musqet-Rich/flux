import type { KnownEntry } from '@flux/protocol';

import type { Tried } from './trial-ways.ts';

const hour = 3_600_000;

// So many "carry on" in a row, however far apart.
const most = 3;

interface Row {
  // The "carry on" that its agent was given since anybody else had a word with it.
  inRow: number;
  readonly mine: Set<string>;
  // How often in a row it carried on and the service gave no answer, in one life of fluxd.
  tries: number;
  // When its last turn ended, if that read a "carry on".
  read: number | undefined;
}

const sessionOf = (one: KnownEntry): string =>
  (one.kind === 'command' ? one.body.to : one.session) ?? '';

const anew = (row: Row): void => {
  row.inRow = 0;
  row.tries = 0;
};

// Flux has nobody carry on for ever: neither at once again and again, nor once in every hour. A turn that
// finishes on a "carry on" is no way out of that, only one on something else, or the word of somebody.
export const trialLoops = ({ entries, restarts }: Tried): string[] => {
  const rows = new Map<string, Row>();
  const wrong: string[] = [];
  const deal = (one: KnownEntry): void => {
    const session = sessionOf(one);
    const row = rows.get(session) ?? { inRow: 0, tries: 0, mine: new Set(), read: undefined };
    rows.set(session, row);
    if (one.kind === 'command' && one.body.name === 'session.continue') anew(row);
    if (one.kind === 'turn.ended') {
      const isOfMine = one.body.read.some((id) => row.mine.has(id));
      // One that the agent opened by itself is nobody's word.
      const isItsOwn = one.body.how === 'finished' && one.body.read.length === 0;
      if (!isItsOwn) row.read = isOfMine ? one.time : undefined;
      if (one.body.how === 'finished' && !isOfMine && !isItsOwn) anew(row);
      if (one.body.how !== 'out' || one.body.reason !== 'service') row.tries = 0;
      else if (isOfMine) row.tries += 1;
      if (row.tries > most)
        wrong.push(`${session} tries a service that is out ${String(row.tries)} times in a row`);
    }
    if (one.kind !== 'queue') return;
    const { id, what, from, status, message } = one.body;
    if (what !== 'carry_on') {
      if (status === 'given' && from !== 'flux') anew(row);
      return;
    }
    const isNew = !row.mine.has(id);
    row.mine.add(id);
    const isOfRest = message?.text?.includes('after your last turn was over') === true;
    if (isNew && isOfRest && row.read !== undefined && one.time - row.read < hour)
      wrong.push(
        `${session} lost its work at rest right after a "carry on", and gets another (${id})`,
      );
    if (!isNew) return;
    // Those have a count of their own, which a restart begins anew (5-accounts, 3.4).
    if (message?.text?.includes('The service could not be reached') === true) return;
    row.inRow += 1;
    if (row.inRow === most + 1)
      wrong.push(`${session} carries on ${String(most + 1)} times in a row`);
  };
  let life = 0;
  for (const one of entries) {
    const now = restarts.filter((at) => at <= one.time).length;
    if (now !== life) for (const row of rows.values()) row.tries = 0;
    life = now;
    deal(one);
  }
  return wrong;
};
