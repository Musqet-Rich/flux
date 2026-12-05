import { pairing } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { createFakeRelay } from '../../test/fake-relay.ts';
import { settingsFixture } from '../../test/settings-fixture.ts';
import { storeOptions } from '../../test/store-options.ts';
import { until } from '../../test/until.ts';
import { createMemoryStorage } from '../client/create-memory-storage.ts';
import { createStore } from '../store/create-store.ts';
import SettingsView from './SettingsView.vue';

// A reload straight onto Settings: the screen is set up while the store is still booting, before
// the stored pairing has a connection, and fetches from the box once it is up.
test('a reload onto Settings fetches the box settings once the stored pairing connects', async () => {
  const relay = await createFakeRelay({
    hello: () => ({ protocol: 1, daemon: 'box', sessions: [] }),
    'pair.request': () => ({ deviceId: 'dev-1' }),
    'devices.list': () => [],
    'settings.get': () => settingsFixture(),
    'skills.list': () => ({ skills: [{ name: 'tidy', body: 'Tidy up.' }] }),
    'daemon.checkUpdate': () => ({
      current: '1.4.0',
      latest: null,
      available: false,
      verified: null,
    }),
  });
  const options = storeOptions({ storage: createMemoryStorage(), socket: relay.socket });
  const first = createStore(options);
  const secret = new Uint8Array(pairing.secretLength);
  const url = pairing.url('https://relay.example', { boxPub: relay.boxPub, secret });
  await first.pair('https://relay.example', new URL(url).hash);
  first.stop();
  const before = relay.calls.length;
  const store = createStore(options);
  const wrapper = mount(SettingsView, { props: { store } });
  await flushPromises();
  expect(relay.calls.slice(before)).toEqual([]);
  await store.boot();
  await until(() => store.state.settings !== null);
  await until(() => store.state.updateCheck !== null);
  await until(() => store.state.skills?.length === 1);
  await flushPromises();
  expect(wrapper.findAll('.skill-row')).toHaveLength(1);
  const methods = relay.calls.slice(before).map((c) => c.method);
  for (const method of ['settings.get', 'devices.list', 'skills.list', 'daemon.checkUpdate']) {
    expect(methods).toContain(method);
  }
  wrapper.unmount();
  store.stop();
});
