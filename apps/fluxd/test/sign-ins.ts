import type { FoundSignIn, SignInAnswer } from '@flux/protocol';
import { settings } from '@flux/protocol';

import type { SignInFound } from '../src/agent/agent.ts';
import { BOX } from './box-log.ts';
import type { RunningBox } from './start-box.ts';

type Found = SignInFound['others'][number];

const organisation = 'org';

const subscription = {
  pays: 'subscription',
  account: { pays: 'subscription', email: 'operator@example.invalid', organisation },
  others: [],
} as const satisfies SignInFound;

const api = {
  pays: 'api',
  account: { pays: 'api', email: 'operator@example.invalid', organisation },
  others: [],
} as const satisfies SignInFound;

const file = '/work/settings.json';

// What an agent could find, all of it made up.
export const signIns = {
  subscription,
  api,
  nobody: { pays: 'nobody', others: [] } as SignInFound,
  // Of an agent that looks after its accounts by itself.
  itsOwn: { pays: 'unknown', isItsOwn: true, others: [] } as SignInFound,
  key: { kind: 'key', name: 'A_KEY', from: 'environment' } as Found,
  repoKey: { kind: 'key', name: 'A_KEY', from: 'repo', file } as Found,
  cloud: { kind: 'cloud', name: 'A_CLOUD', from: 'person', file } as Found,
  headers: {
    kind: 'headers',
    name: 'HEADERS',
    from: 'repo',
    file,
    carriesSignIn: false,
  } as Extract<Found, { kind: 'headers' }>,
  address: {
    kind: 'address',
    name: 'AN_ADDRESS',
    from: 'repo',
    file,
    origin: 'https://server.invalid',
    hasPath: false,
    hash: 'ab'.repeat(32),
  } as Extract<Found, { kind: 'address' | 'proxy' }>,
  managed: { kind: 'other', name: 'A_POLICY', from: 'managed', file: '/managed.json' } as Found,
  // The same account, with all this beside it.
  and: (...others: Found[]): SignInFound => ({ ...subscription, others }),
  idOf: ({ account }: { account: Record<'organisation' | 'email' | 'pays', string> }): string =>
    [account.organisation, account.email, account.pays].join('/'),
  // As an app writes what the person chose for all that this session asks about, or asked before.
  // Gives that back.
  answer: (
    { store, state }: RunningBox,
    session: string,
    answer: SignInAnswer['answer'] | null,
    asked: readonly FoundSignIn[] = state(session)?.foundSignIns ?? [],
  ): readonly FoundSignIn[] => {
    store.append(
      asked.map(({ id, name, place, from, address }) => ({
        kind: 'setting',
        body: {
          name: settings.writeName({ sort: 'sign-in', box: BOX, of: id }),
          value: answer && { answer, name, place, from, ...(address && { address }) },
        },
      })),
    );
    return asked;
  },
  pick: ({ store }: RunningBox, account: string | null): void => {
    const name = settings.writeName({ sort: 'current', box: BOX });
    store.append([{ kind: 'setting', body: { name, value: account } }]);
  },
};
