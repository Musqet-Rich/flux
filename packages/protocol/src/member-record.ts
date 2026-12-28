import { guards } from './guards.ts';
import { ids } from './ids.ts';
import { limits } from './limits.ts';
import type { Reading } from './read-json.ts';
import { readJson } from './read-json.ts';

// One record of the member list (3-security, 2.4), frozen at 3.0. Whoever holds one keeps `text`
// and passes that on, character for character: it may hold fields and kinds from a later 3.x.
//
// Not checked here: that `id` is made from `key` (`ids`). Whoever takes in an `add` hashes the key
// and compares, or a member could be let in under the id of another.

export type MemberType = 'app' | 'full' | 'limited';

export type MemberRecord =
  | {
      kind: 'add';
      id: string;
      type: MemberType;
      key: string;
      time: number;
      // The box it was added through.
      through: string;
      // What it called itself when it paired, for people. Missing if there is none that can be
      // shown: a bad name never costs a member its record.
      name?: string;
    }
  // Needs only its id, so that nothing else wrong in it can undo a removal. The time is for people,
  // and missing if there is none.
  | { kind: 'remove'; id: string; time?: number }
  // Another kind, or one of these two without what it needs. It is kept and has no effect.
  | { kind: 'unknown' };

export interface KeptMemberRecord {
  text: string;
  record: MemberRecord;
}

// The last moment a `Date` can hold.
const isTime = guards.isWhole(0, 8.64e15);
const isType = guards.isText(64);
const isName = guards.isText(200);

// A type from a later 3.x counts as the one that may do least (2-messages-versions, 2.1 item 9).
const readType = (type: string): MemberType =>
  type === 'app' || type === 'full' ? type : 'limited';

const readRecord = (fields: Record<string, unknown>): MemberRecord => {
  const { kind, id, type, key, time, through, name } = fields;
  if (!ids.isMember(id)) return { kind: 'unknown' };
  if (kind === 'remove') return isTime(time) ? { kind, id, time } : { kind, id };
  if (kind !== 'add' || !isTime(time) || !isType(type)) return { kind: 'unknown' };
  if (!ids.isKey(key) || !ids.isMember(through)) return { kind: 'unknown' };
  const added = { kind, id, type: readType(type), key, time, through } as const;
  return isName(name) ? { ...added, name } : added;
};

export const memberRecord = (input: unknown): Reading<KeptMemberRecord> => {
  const json = readJson(input, limits.memberRecord);
  if (!json.ok) return json;
  const { text, data } = json.value;
  if (!guards.isRecord(data)) return { ok: false, refusal: 'bad_shape' };
  return { ok: true, value: { text, record: readRecord(data) } };
};
