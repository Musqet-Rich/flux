import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import type { SyncStorage } from '../browser-storage.ts';
import StaleApp from './StaleApp.vue';

// The banner for an app older than its daemon (ADR 0021 § 7, #225): shown when `hello.version`
// is newer than this build, never for an older, equal or unreadable one; Reload reloads, and Not
// now hides it, across remounts, until the daemon reports another version.

const memory = (): SyncStorage => {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
};

const rig = async (app: string, storage: SyncStorage = memory()) => {
  const box = await pairedStore([]);
  const reloads: number[] = [];
  const mountIt = () =>
    mount(StaleApp, {
      props: { store: box.store, app, storage, reload: () => reloads.push(1) },
    });
  return { box, reloads, mountIt, wrapper: mountIt() };
};

const show = async (r: Awaited<ReturnType<typeof rig>>, v: string | null): Promise<void> => {
  r.box.store.state.daemonVersion = v;
  await flushPromises();
};

test('a daemon newer than the app asks for a reload, and Reload reloads', async () => {
  const r = await rig('1.5.0');
  await show(r, '1.6.0');
  expect(r.wrapper.find('.what').text()).toBe('Flux has updated. Reload to get the latest app.');
  expect(r.wrapper.text()).not.toContain('—');
  await r.wrapper.find('.actions button').trigger('click');
  expect(r.reloads).toHaveLength(1);
  r.wrapper.unmount();
  r.box.store.stop();
});

test.each(['1.5.0', '1.4.9', null, 'nonsense'])('a daemon on %s shows nothing', async (v) => {
  const r = await rig('1.5.0');
  await show(r, v);
  expect(r.wrapper.find('.stale').exists()).toBe(false);
  r.wrapper.unmount();
  r.box.store.stop();
});

test('a pre-release app is older than the release of the same version', async () => {
  const r = await rig('1.6.0-rc.1');
  await show(r, '1.6.0');
  expect(r.wrapper.find('.stale').exists()).toBe(true);
  r.wrapper.unmount();
  r.box.store.stop();
});

test('switching to an older daemon hides it, and back to the newer one shows it again', async () => {
  const r = await rig('1.5.0');
  await show(r, '1.6.0');
  await show(r, '1.4.0');
  expect(r.wrapper.find('.stale').exists()).toBe(false);
  await show(r, '1.6.0');
  expect(r.wrapper.find('.stale').exists()).toBe(true);
  r.wrapper.unmount();
  r.box.store.stop();
});

test('Not now hides it for that daemon version, across a remount, and not for the next', async () => {
  const r = await rig('1.5.0');
  await show(r, '1.6.0');
  await r.wrapper.find('.actions .secondary').trigger('click');
  expect(r.wrapper.find('.stale').exists()).toBe(false);
  r.wrapper.unmount();
  const again = r.mountIt();
  await flushPromises();
  expect(again.find('.stale').exists()).toBe(false);
  await show(r, '1.7.0');
  expect(again.find('.stale').exists()).toBe(true);
  again.unmount();
  r.box.store.stop();
});

test('a dismissal covers older daemons too, so switching between two does not ask again', async () => {
  const r = await rig('1.5.0');
  await show(r, '1.7.0');
  await r.wrapper.find('.actions .secondary').trigger('click');
  await show(r, '1.6.0');
  expect(r.wrapper.find('.stale').exists()).toBe(false);
  await show(r, '1.7.0');
  expect(r.wrapper.find('.stale').exists()).toBe(false);
  r.wrapper.unmount();
  r.box.store.stop();
});

test('a stored dismissal that is not a version counts as none', async () => {
  const storage = memory();
  storage.setItem('flux.staleAppDismissed', 'junk');
  const r = await rig('1.5.0', storage);
  await show(r, '1.6.0');
  expect(r.wrapper.find('.stale').exists()).toBe(true);
  r.wrapper.unmount();
  r.box.store.stop();
});
