import type { Spend } from '@flux/protocol';
import { expect, test } from 'vitest';

import { ClientError } from '../client/client-error.ts';
import { pairedStore } from '../../test/paired-store.ts';
import { accountKey, spendFixture } from '../../test/spend-fixture.ts';
import { until } from '../../test/until.ts';

const shown = (spend: Spend | 'none' | null): Spend | null => (spend === 'none' ? null : spend);

// Answers with the fixture until `failing` is set, then refuses as a broken box would.
const flaky = () => {
  const state = { failing: false };
  const read = (): Spend => {
    if (state.failing) throw new ClientError('internal', 'boom');
    return spendFixture();
  };
  return { state, read };
};

// Takes the one account the fixture lists and refuses any other key.
const setStopLine = (p: { key: string }): Record<string, never> => {
  if (p.key !== accountKey('ops')) throw new ClientError('not_found', 'no such account');
  return {};
};

// The Spend page's store side (spend-actions.ts): reads fold while one is in flight, an older
// daemon degrades to `none`, a failed read keeps what is shown, a stop line patches the reading.

test('reads asked for while one is in flight fold into one more read', async () => {
  const box = await pairedStore([], { 'spend.read': () => spendFixture() });
  await Promise.all([box.store.refreshSpend(), box.store.refreshSpend(), box.store.refreshSpend()]);
  await until(() => box.calls('spend.read').length === 2);
  expect(box.store.state.spend).toEqual(spendFixture());
  await box.store.refreshSpend();
  expect(box.calls('spend.read').length).toBe(3);
  box.store.stop();
});

test('a daemon without the method answers not_found: no Spend page', async () => {
  const box = await pairedStore([]);
  await box.store.refreshSpend();
  expect(box.store.state.spend).toBe('none');
  expect(box.store.state.error).toBeNull();
  box.store.stop();
});

test('a failed read keeps the reading already shown and raises no error', async () => {
  const answer = flaky();
  const box = await pairedStore([], { 'spend.read': answer.read });
  await box.store.refreshSpend();
  answer.state.failing = true;
  await box.store.refreshSpend();
  expect(box.store.state.spend).toEqual(spendFixture());
  expect(box.store.state.error).toBeNull();
  box.store.stop();
});

test('a stop line patches the reading; a refusal goes to state.error', async () => {
  const box = await pairedStore([], {
    'spend.read': () => spendFixture(),
    'spend.setStopLine': setStopLine,
  });
  await box.store.refreshSpend();
  expect(await box.store.setStopLine(accountKey('ops'), 0.5)).toBe(true);
  expect(shown(box.store.state.spend)?.accounts[0]?.stopLine).toBe(0.5);
  expect(await box.store.setStopLine(accountKey('ops'), null)).toBe(true);
  expect(shown(box.store.state.spend)?.accounts[0]).not.toHaveProperty('stopLine');
  expect(await box.store.setStopLine(accountKey('gone'), 0.5)).toBe(false);
  expect(box.store.state.error?.message).toContain('no such account');
  box.store.stop();
});
