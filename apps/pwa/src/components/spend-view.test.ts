import type { Spend } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { accountKey, spendAccount, spendFixture } from '../../test/spend-fixture.ts';
import { until } from '../../test/until.ts';
import SpendView from './SpendView.vue';

// A box whose spend reading the stop-line handler edits, as the daemon keeps it.
const spendBox = async (spend: Spend = spendFixture()) =>
  pairedStore([], {
    'spend.read': () => structuredClone(spend),
    'spend.setStopLine': (p) => {
      const row = spend.accounts.find((a) => a.key === p.key);
      if (row !== undefined) {
        if (p.stopLine === null) delete row.stopLine;
        else row.stopLine = p.stopLine;
      }
      return {};
    },
  });

const halfWeek = { name: 'seven_day', utilisation: 0.5, resetsAt: '2099-01-01T00:00:00Z' };

const shown = (box: Awaited<ReturnType<typeof spendBox>>): Spend | null => {
  const spend = box.store.state.spend;
  return spend === 'none' ? null : spend;
};

const loaded = async (box: Awaited<ReturnType<typeof spendBox>>) => {
  const wrapper = mount(SpendView, { props: { store: box.store } });
  await until(() => shown(box) !== null);
  await flushPromises();
  return wrapper;
};

test('shows the accounts on top and the sessions grouped, biggest first', async () => {
  const box = await spendBox();
  const wrapper = await loaded(box);
  const account = wrapper.get('.account');
  expect(account.get('.label').text()).toBe('ops@example.com');
  expect(account.get('.week .pct').text()).toBe('42%');
  expect(account.get('.week .projected').text()).toContain('over 100%');
  expect(account.get('.week .stop').attributes('style')).toContain('calc(80% - 1.6px)');
  expect(account.find('.five-hour .stop').exists()).toBe(false);
  expect(account.get<HTMLInputElement>('.stop-input').element.value).toBe('80');
  const heads = wrapper.findAll('details.group summary .head').map((h) => h.text());
  expect(heads).toEqual(['Director Title dir', 'Lead Title lead-b', 'Lead Title lead-a']);
  const leadA = wrapper.findAll('details.group')[2];
  expect(leadA?.findAll('.spend-session .title').map((t) => t.text())).toEqual([
    'Title a2',
    'Title a1',
    'Title lead-a (own)',
  ]);
  expect(leadA?.attributes('open')).toBeDefined();
  const unmanaged = wrapper.get('.unmanaged');
  expect(unmanaged.findAll('.flag').map((f) => f.text())).toEqual(['deleted', 'archived']);
  box.store.stop();
});

test('a stop line is saved as a fraction, blank clears it, a bad value is refused', async () => {
  const box = await spendBox();
  const start = box.relay.calls.length;
  const wrapper = await loaded(box);
  // Typing back the stored value, as the field rounds it, sends nothing.
  await wrapper.get('.stop-input').setValue('80');
  await wrapper.get('.stop-input').setValue('80.04');
  await flushPromises();
  expect(box.calls('spend.setStopLine')).toEqual([]);
  const input = wrapper.get('.stop-input');
  await input.setValue('65');
  await until(() => shown(box)?.accounts[0]?.stopLine === 0.65);
  await flushPromises();
  expect(wrapper.get('.week .stop').attributes('style')).toContain('calc(65%');
  await input.setValue('');
  await until(() => shown(box)?.accounts[0]?.stopLine === undefined);
  await flushPromises();
  expect(wrapper.find('.week .stop').exists()).toBe(false);
  await input.setValue('150');
  await flushPromises();
  expect(wrapper.find('.error').exists()).toBe(true);
  expect(box.calls('spend.setStopLine')).toEqual([
    { key: accountKey('ops'), stopLine: 0.65 },
    { key: accountKey('ops'), stopLine: null },
  ]);
  // The page only reads spend and saves stop lines: it asks nothing of any session.
  const methods = new Set(box.relay.calls.slice(start).map((c) => c.method));
  expect([...methods].toSorted()).toEqual(['spend.read', 'spend.setStopLine']);
  box.store.stop();
});

test('a live rate_limit event reads the page again', async () => {
  const spend = spendFixture();
  const box = await spendBox(spend);
  const wrapper = await loaded(box);
  const before = box.calls('spend.read').length;
  spend.accounts = [spendAccount('ops', { windows: [halfWeek] })];
  await box.relay.emit(
    box.event(1, 'rate_limit', {
      windows: [{ name: 'seven_day', utilisation: 0.5, resetsAt: '2099-01-01T00:00:00Z' }],
    }),
  );
  await until(() => box.calls('spend.read').length > before);
  await until(() => shown(box)?.accounts[0]?.windows[0]?.utilisation === 0.5);
  await flushPromises();
  expect(wrapper.get('.week .pct').text()).toBe('50%');
  box.store.stop();
});

test('a daemon without spend.read says so instead of loading forever', async () => {
  const box = await pairedStore([]);
  const wrapper = mount(SpendView, { props: { store: box.store } });
  await until(() => box.store.state.spend === 'none');
  await flushPromises();
  expect(wrapper.get('.hint').text()).toContain('does not report spend');
  expect(wrapper.find('.reload').exists()).toBe(false);
  box.store.stop();
});

test('no readings and no tokens yet', async () => {
  const spend = spendFixture({ accounts: [], leads: [], unmanaged: [] });
  delete spend.director;
  const empty = await spendBox(spend);
  const wrapper = await loaded(empty);
  expect(wrapper.text()).toContain('No account readings yet.');
  expect(wrapper.text()).toContain('No session has used tokens this week.');
  empty.store.stop();
});

test('a refused save puts the stored stop line back in the field', async () => {
  const box = await spendBox();
  const wrapper = await loaded(box);
  box.relay.refuseCall('spend.setStopLine', 'internal');
  await wrapper.get('.stop-input').setValue('30');
  await until(() => box.store.state.error !== null);
  await flushPromises();
  expect(wrapper.get<HTMLInputElement>('.stop-input').element.value).toBe('80');
  expect(wrapper.get('.week .stop').attributes('style')).toContain('calc(80%');
  box.store.stop();
});

test('a stop line at 100% draws its marker inside the bar', async () => {
  const box = await spendBox(spendFixture({ accounts: [spendAccount('ops', { stopLine: 1 })] }));
  const wrapper = await loaded(box);
  expect(wrapper.get('.week .stop').attributes('style')).toContain('calc(100% - 2px)');
  box.store.stop();
});

test('a Lead group folds and opens from its summary', async () => {
  const box = await spendBox();
  const wrapper = await loaded(box);
  const lead = wrapper.findAll<HTMLDetailsElement>('details.group')[1];
  expect(lead?.element.open).toBe(true);
  await lead?.get('summary').trigger('click');
  expect(lead?.element.open).toBe(false);
  await lead?.get('summary').trigger('click');
  expect(lead?.element.open).toBe(true);
  box.store.stop();
});
