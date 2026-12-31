import type { KnownEntry, TurnEnded } from '@flux/protocol';

import type { Tried } from './trial-ways.ts';

const hour = 3_600_000;

// So many "carry on" in a row for work that was lost at rest, however far apart.
const most = 3;

interface Row {
  // Those "carry on" for work lost at rest that it got since anybody else had a word with it.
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

// One that the agent opened by itself is nobody's word.
const isItsOwn = ({ how, read }: TurnEnded): boolean => how === 'finished' && read.length === 0;

// A "carry on" that a crash or a kill cut gets no other until somebody has a word with it (4-session-life, 3.2),
// or a crash loop would go on for ever.
const onceCut = (entries: readonly KnownEntry[]): string[] => {
  const mine = new Set<string>();
  const cut = new Set<string>();
  return entries.flatMap((one) => {
    const session = sessionOf(one);
    if (one.kind === 'command' && one.body.name === 'session.continue') cut.delete(session);
    if (one.kind === 'turn.ended' && !isItsOwn(one.body)) {
      const isCut = one.body.how === 'cut' && one.body.read.some((id) => mine.has(id));
      if (isCut) cut.add(session);
      else cut.delete(session);
    }
    if (one.kind !== 'queue') return [];
    const { id, what, from, status, onlyToKnow } = one.body;
    const isThere = status === 'waiting' || status === 'given';
    if (what === 'carry_on') mine.add(id);
    // Whoever writes has it go on, also with the "carry on" that waits before what they wrote.
    else if (from !== 'flux' && onlyToKnow !== true && isThere) cut.delete(session);
    return what === 'carry_on' && status === 'given' && cut.delete(session)
      ? [`${session} carries on again though its last "carry on" was cut (${id})`]
      : [];
  });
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
      const isOwn = isItsOwn(one.body);
      if (!isOwn) row.read = isOfMine ? one.time : undefined;
      if (one.body.how === 'finished' && !isOfMine && !isOwn) anew(row);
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
    // One for a service that is out has a count of its own, and one for an account waits until that can pay again.
    if (!isNew || !isOfRest) return;
    row.inRow += 1;
    if (row.inRow === most + 1)
      wrong.push(`${session} carries on ${String(most + 1)} times in a row for work lost at rest`);
  };
  let life = 0;
  for (const one of entries) {
    const now = restarts.filter((at) => at <= one.time).length;
    if (now !== life) for (const row of rows.values()) row.tries = 0;
    life = now;
    deal(one);
  }
  return [...wrong, ...onceCut(entries)];
};
