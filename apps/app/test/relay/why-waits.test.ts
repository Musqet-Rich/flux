import { expect, test } from 'vitest';

import type { SignInFound } from '../../../fluxd/src/agent/agent.ts';
import { signIns } from '../../../fluxd/test/sign-ins.ts';
import { boxAnswers } from '../../src/chat/box-answers.ts';
import type { FoundText } from '../../src/chat/found-text.ts';
import { foundText } from '../../src/chat/found-text.ts';
import type { Connection } from '../../src/connection/connection.ts';
import { reached } from '../reached.ts';
import { begunWith } from './begun-with.ts';
import { firstSession } from './first-session.ts';

// What a chat says of a session that waits, and what the operator's answer does, at a real fluxd
// behind the real relay.

const patience = 30_000;
const hello = 're: Hello there';

const textsOf = (connection: Connection): FoundText[] => {
  const row = firstSession(connection).row();
  const { values } = connection.values.now();
  return (row?.state?.foundSignIns ?? []).map((one) =>
    foundText(one, values, String(row?.owner), 'its box'),
  );
};
const answer = (connection: Connection, which: 'use' | 'leave'): void => {
  const { give } = boxAnswers(connection);
  for (const { setting, seen, [which]: value } of textsOf(connection)) {
    give(setting, value ?? 'none', { seen, asked: '' });
  }
};

test.each(['use', 'leave'] as const)(
  'something was found: after "%s" the message is read',
  async (which) => {
    const { connection } = await begunWith(() => signIns.and(signIns.key));
    const session = firstSession(connection);
    await session.waitsFor('sign_in');
    expect(textsOf(connection)).toMatchObject([{ title: 'A_KEY', seen: null }]);
    answer(connection, which);
    await session.says(hello);
  },
  patience,
);

test(
  'a yes to one address is none to another that has come in its place',
  async () => {
    const at = { hash: 'ab'.repeat(32), origin: 'https://one.invalid' };
    const { connection } = await begunWith(() => signIns.and({ ...signIns.address, ...at }));
    const session = firstSession(connection);
    await session.waitsFor('sign_in');
    const [first] = textsOf(connection);
    Object.assign(at, { hash: 'cd'.repeat(32), origin: 'https://two.invalid' });
    answer(connection, 'use');
    await reached(connection.sessions, () =>
      JSON.stringify(session.row()?.state).includes('two.invalid'),
    );
    expect(first?.use?.address?.origin).toBe('https://one.invalid');
    answer(connection, 'use');
    await session.says(hello);
  },
  patience,
);

test(
  'an API account is used once it is picked, and not before',
  async () => {
    const { connection } = await begunWith(() => signIns.api);
    const session = firstSession(connection);
    await session.waitsFor('no_account');
    expect(await session.pick()).toMatchObject({ type: 'api' });
    await session.says(hello);
  },
  patience,
);

test(
  'signed in to another account before the first message: it is asked about, and can be picked',
  async () => {
    const other = { ...signIns.subscription.account, email: 'other@example.invalid' };
    const now: { found: SignInFound } = { found: signIns.subscription };
    const { connection } = await begunWith(
      () => now.found,
      () => {
        now.found = { ...signIns.subscription, account: other };
      },
    );
    const session = firstSession(connection);
    await session.waitsFor('other_account');
    expect(await session.pick()).toMatchObject({ name: 'other@example.invalid' });
    await session.says(hello);
  },
  patience,
);

test(
  'nor is one that took the place of the account from before',
  async () => {
    const now: { found: SignInFound } = { found: signIns.subscription };
    const { connection } = await begunWith(() => now.found);
    const session = firstSession(connection);
    await session.says(hello);
    now.found = signIns.api;
    session.send('And now');
    await session.waitsFor('other_account');
    expect(await session.pick()).toMatchObject({ type: 'api' });
    await session.says('re: And now');
  },
  patience,
);

const out = { how: 'out', reason: 'No more.' } as const;

test.each([
  ['service', { ...out, why: 'service' }, 'tries again by itself'],
  ['no_account', { ...out, why: 'limit' }, 'The account is used up. It tries again '],
  ['no_account', { ...out, why: 'limit', resetsAt: Date.UTC(2100, 0) }, 'It continues '],
  ['no_account', { ...out, why: 'billing' }, 'was refused. It tries again '],
] as const)(
  'after a turn that ended early, "%s", it is true that it goes on by itself',
  async (why, end, words) => {
    const { connection } = await begunWith(() => signIns.subscription, undefined, [end]);
    const session = firstSession(connection);
    await session.waitsFor(why);
    expect(session.row()?.queued).toBe(1);
    expect(session.whyText()).toContain(words);
  },
  patience,
);
