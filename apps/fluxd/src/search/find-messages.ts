import type { SearchHit } from '@flux/protocol';
import { searchPiece, searchText } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { Said } from '../log/sayings.ts';
import type { SearchIndex } from './search-index.ts';

type Log = Pick<LogStore, 'shownAt' | 'values' | 'toOurs'>;

export interface Found {
  readonly hits: SearchHit[];
  readonly isMore: boolean;
}

const mostHits = 50;
// Of what the index gives, so many are looked at in the log. Some of it may not be shown, or have the
// letters in another order.
const mostLookedAt = 1000;
const atOnce = 100;

const titleOf = (store: Log, session: string): string | undefined => {
  if (store.values('session.deleted', session)[0]?.body.deleted === true) return undefined;
  const [created] = store.values('session.created', session);
  const titles = store
    .values('session.mark', session)
    .flatMap(({ body }) => (body.name === 'title' ? [body.value] : []));
  return created && (titles[0] ?? created.body.title);
};

const hitOf = (store: Log, one: Said, words: readonly string[]): SearchHit | undefined => {
  const parts = searchText.partsIn(one.text, words);
  if (parts === undefined) return undefined;
  const { session, place, by } = one;
  const title = titleOf(store, session);
  // The first title of a session stays in the log when it gets another.
  if (title === undefined || (by === 'title' && title !== one.text)) return undefined;
  const time = Math.max(0, store.toOurs(place.log.slice(0, 22), one.time));
  return {
    session,
    place,
    by,
    title: searchPiece(title, []).text,
    time,
    ...searchPiece(one.text, parts),
  };
};

// The newest that say all of these words. `turn` lets everything else go on for a moment, and throws
// if nobody wants the answer any more.
export const findMessages = async (
  { index, store }: { index: SearchIndex; store: Log },
  words: readonly string[],
  turn: () => Promise<void>,
): Promise<Found> => {
  const hits: SearchHit[] = [];

  // The newest of all shards, as none of them can have a newer one that it does not give.
  const ofAll = async (below: number, shards: readonly number[]): Promise<number[]> => {
    const [shard, ...rest] = shards;
    if (shard === undefined) return [];
    await turn();
    const ids = index.newest(shard, words, below, atOnce);
    return [...ids, ...(await ofAll(below, rest))];
  };

  const look = async (ids: readonly number[]): Promise<boolean> => {
    const [id, ...rest] = ids;
    if (id === undefined) return false;
    if (hits.length === mostHits) return true;
    const place = index.placeOf(id);
    const said = place && store.shownAt(place);
    const hit = said && hitOf(store, said, words);
    if (hit) hits.push(hit);
    await turn();
    return look(rest);
  };

  const from = async (below: number, looked: number): Promise<boolean> => {
    if (looked >= mostLookedAt) return true;
    const all = (await ofAll(below, index.shards())).toSorted((a, b) => b - a);
    const ids = all.slice(0, atOnce);
    if (await look(ids)) return true;
    const last = ids.at(-1);
    return ids.length === atOnce && last !== undefined && from(last, looked + atOnce);
  };

  const isMore = await from(Number.MAX_SAFE_INTEGER, 0);
  return { hits, isMore };
};
