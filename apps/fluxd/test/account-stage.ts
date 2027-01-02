import type { AccountState, SessionState } from '@flux/protocol';

import type { LogStore } from '../src/log/log-store.ts';
import { type Phone, type PushWorld, pushWorld } from './push-world.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const plan = 'org/someone@example.com/subscription';
const waiting = { run: 'waiting_for_account', why: 'no_account' } as const;

export interface AccountStage {
  world: PushWorld;
  phone: Phone;
  // What the box writes of its account.
  says: (state: Partial<AccountState>) => void;
  out: (why?: string, resets?: number | null) => void;
  // A turn is tried, and comes to its end if it is paid by `account`.
  tries: (session: string) => void;
  works: (session: string, account?: string, how?: 'finished' | 'stopped') => void;
  session: (state?: Partial<SessionState>) => string;
  titles: () => string[];
}

// A box whose sessions stop for their account, and a phone that hears of it.
export const accountStage = async (): Promise<AccountStage> => {
  const world = await pushWorld();
  const phone = await world.phone();
  const write = (drafts: Parameters<LogStore['append']>[0]): void => {
    world.at().store.append(drafts);
  };
  const says = (state: Partial<AccountState>): void => {
    const body = { account: plan, signedIn: true, ...state, readAt: world.now() };
    write([{ kind: 'account.state', body }]);
  };
  write([
    { kind: 'box.info', body: { version: '3.0.0', features: [], name: 'harbour' } },
    { kind: 'account.using', body: { account: plan } },
  ]);
  says({});
  const tries = (session: string): void => {
    says({ outUntil: null, out: null });
    world.at().state(session, { run: 'working', doing: 'turn', turn: null });
  };
  return {
    world,
    phone,
    says,
    out: (why = 'limit', resets = world.now() + 2 * HOUR) => {
      says({ outUntil: resets ?? world.now() + 30 * MINUTE, out: { why, resets } });
    },
    tries,
    works: (session, account = plan, how = 'finished') => {
      const turn = crypto.randomUUID();
      const body = { turn, how, read: [], account };
      write([{ kind: 'turn.ended', session, term: 1, body }]);
      world.at().state(session, {
        turn: { id: turn, openedBy: 'message', ended: world.now(), how },
      });
    },
    session: (state = waiting) => {
      const session = world.at().begin('Fix it');
      world.at().state(session, state);
      return session;
    },
    titles: () =>
      world
        .got(phone)
        .filter(({ tag }) => tag.startsWith('box:account'))
        .map(({ title }) => title),
  };
};
