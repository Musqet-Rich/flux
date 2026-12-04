import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import SessionMenu from './SessionMenu.vue';

// The session meter's switch in the session menu (protocol.md § 7 `sessions.setMeter`): it shows
// the summary's flag, and a tap asks the box for the other one and reads the list again.

const meterBox = async () => {
  // Listed only when on, as the box does ("absent, never false").
  const box: { listed: { meter?: true } } = { listed: {} };
  const paired = await pairedStore([], {
    'sessions.setMeter': (p) => {
      box.listed = p.on ? { meter: true } : {};
      return {};
    },
    'sessions.list': () => [
      {
        session: 's1',
        title: 'First',
        repo: '/repos/r',
        branch: 'flux/one',
        harness: 'claude',
        state: 'idle',
        lastSeq: 0,
        updatedAt: '2026-01-01T00:00:00Z',
        ...box.listed,
      },
    ],
  });
  const wrapper = mount(SessionMenu, { props: { store: paired.store, session: 's1' } });
  return { ...paired, wrapper };
};

const meterItem = async (wrapper: ReturnType<typeof mount>) => {
  await wrapper.find('button[aria-haspopup="menu"]').trigger('click');
  return wrapper.find('[role="menuitemcheckbox"]');
};

test('the meter switch turns the meter on, then off, following the listed flag', async () => {
  const { wrapper, calls, store } = await meterBox();
  const off = await meterItem(wrapper);
  expect(off.attributes('aria-checked')).toBe('false');
  expect(off.text()).toBe('Session meter: off');
  await off.trigger('click');
  await until(() => store.state.sessions[0]?.meter === true);
  await flushPromises();
  const on = await meterItem(wrapper);
  expect(on.attributes('aria-checked')).toBe('true');
  expect(on.text()).toBe('Session meter: on');
  await on.trigger('click');
  await until(() => calls('sessions.setMeter').length === 2);
  expect(calls('sessions.setMeter')).toEqual([
    { session: 's1', on: true },
    { session: 's1', on: false },
  ]);
  store.stop();
});
