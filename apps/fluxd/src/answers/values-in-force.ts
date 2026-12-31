import type { LogStore } from '../log/log-store.ts';

// Never what notifications are signed with and sent to.
const kinds = [
  'setting',
  'box.info',
  'box.update',
  'account',
  'account.state',
  'account.using',
] as const;

// The entries in force of all values that are not about a session.
export const valuesInForce = (store: Pick<LogStore, 'values'>): string[] =>
  kinds.flatMap((kind) => store.values(kind).map(({ text }) => text));
