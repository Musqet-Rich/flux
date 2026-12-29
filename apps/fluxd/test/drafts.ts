import type { Draft } from '../src/log/log-store.ts';

// What a box writes about a session that it owns since it was opened.
export const drafts = {
  say: (session: string, text: string): Draft => ({
    kind: 'msg.agent',
    session,
    term: 1,
    body: { turn: 't', text },
  }),
  queued: (session: string, id: string, more: object = {}): Draft => ({
    kind: 'queue',
    session,
    term: 1,
    body: {
      id,
      from: 'operator',
      mode: 'queue',
      status: 'waiting',
      message: { text: `text ${id}` },
      ...more,
    },
  }),
  titled: (session: string, value: string): Draft => ({
    kind: 'session.mark',
    session,
    body: { name: 'title', value },
  }),
};
