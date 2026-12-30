import type { KnownEntry, Requests, SearchHit } from '@flux/protocol';
import { searchPiece, searchText } from '@flux/protocol';

import type { PretendLog } from './pretend-log.ts';
import type { PretendSessions } from './pretend-sessions.ts';

interface From {
  log: PretendLog;
  sessions: PretendSessions;
}

const mostHits = 50;

const saidIn = (one: KnownEntry): Required<Pick<SearchHit, 'by' | 'text'>> | undefined => {
  if (one.kind === 'msg.agent') return { by: 'agent', text: one.body.text };
  if (one.kind === 'msg.user' && one.body.from === 'operator') {
    return { by: 'operator', text: one.body.text };
  }
  if (one.kind === 'session.created') return { by: 'title', text: one.body.title };
  return one.kind === 'session.mark' && one.body.name === 'title'
    ? { by: 'title', text: one.body.value ?? '' }
    : undefined;
};

// Whether the agent has this message from another turn by now, or not any more. The entry of the
// queue says in which it was given last.
const isGivenElsewhere = (one: KnownEntry, log: PretendLog): boolean => {
  if (one.kind !== 'msg.user') return false;
  const { id, turn } = one.body;
  const last = log.inForce('queue', one.session).find(({ body }) => body.id === id);
  return last !== undefined && (last.body.status !== 'given' || last.body.turn !== turn);
};

// Finds what a real fluxd does, and looks through everything for it.
export const pretendSearch = (
  { log, sessions }: From,
  { text }: Requests['search']['params'],
): { parts: [Requests['search']['result']] } => {
  const words = searchText.words(text);
  const rows = new Map(sessions.rows().map((row) => [row.session, row]));
  const hits = log.all().flatMap((one): SearchHit[] => {
    const { session = '', time } = one;
    const row = rows.get(session);
    const said = saidIn(one);
    if (row === undefined || said === undefined || typeof row.deleted === 'number') return [];
    if (said.by === 'title' && said.text !== row.title) return [];
    const found = searchText.partsIn(said.text, words);
    if (found === undefined || isGivenElsewhere(one, log)) return [];
    const place = { log: one.log, seq: one.seq };
    const { title } = row;
    return [{ session, place, by: said.by, title, time, ...searchPiece(said.text, found) }];
  });
  const newest = hits.toReversed();
  return {
    parts: [{ hits: newest.slice(0, mostHits), ...(newest.length > mostHits && { more: true }) }],
  };
};
