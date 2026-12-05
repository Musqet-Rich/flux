import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import type { SyncStorage } from '../browser-storage.ts';
import OldBox from './OldBox.vue';

// The banner for a daemon older than the app (ADR 0021 § 7, refs #225): shown when
// `hello.version` is older than this build, never for a newer, equal or unreadable one; Update
// asks for Settings, where a released daemon updates itself (§ 6); Not now
// hides it, across remounts, until the daemon reports a newer version still older than the app.

const memory = (): SyncStorage => {
  const map = new Map<string, string>();
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
};

const rig = async (app: string, storage: SyncStorage = memory()) => {
  const box = await pairedStore([]);
  const mountIt = () => mount(OldBox, { props: { store: box.store, app, storage } });
  return { box, storage, mountIt, wrapper: mountIt() };
};

const show = async (r: Awaited<ReturnType<typeof rig>>, v: string | null): Promise<void> => {
  r.box.store.state.daemonVersion = v;
  await flushPromises();
};

const shown = (r: Awaited<ReturnType<typeof rig>>): boolean => r.wrapper.find('.old').exists();

test('a released daemon older than the app points to Settings, which Update opens', async () => {
  const r = await rig('1.6.0');
  await show(r, '1.5.0');
  expect(r.wrapper.find('.what').text()).toBe(
    'This box runs an older Flux. Update it in Settings.',
  );
  expect(r.wrapper.text()).not.toContain('—');
  await r.wrapper.find('.actions .update').trigger('click');
  expect(r.wrapper.emitted('update')).toEqual([[]]);
  r.wrapper.unmount();
  r.box.store.stop();
});

// One below 1.0.0, a source-run `0.0.0-dev` among them, has no `daemon.update` to run.
test.each(['0.0.0-dev', '0.9.0'])('a daemon on %s says to update it from the box', async (v) => {
  const r = await rig('1.6.0');
  await show(r, v);
  expect(r.wrapper.find('.what').text()).toBe(
    'This box runs an older Flux. Update it from the box.',
  );
  expect(r.wrapper.find('.actions .update').exists()).toBe(false);
  r.wrapper.unmount();
  r.box.store.stop();
});

test.each(['1.6.0', '1.7.0', null, 'nonsense', ''])('a daemon on %s shows nothing', async (v) => {
  const r = await rig('1.6.0');
  await show(r, v);
  expect(shown(r)).toBe(false);
  r.wrapper.unmount();
  r.box.store.stop();
});

test('an app that is not a version shows nothing', async () => {
  const r = await rig('dev');
  await show(r, '1.5.0');
  expect(shown(r)).toBe(false);
  r.wrapper.unmount();
  r.box.store.stop();
});

test('a pre-release daemon is older than the release of the same version', async () => {
  const r = await rig('1.6.0');
  await show(r, '1.6.0-rc.1');
  expect(shown(r)).toBe(true);
  r.wrapper.unmount();
  r.box.store.stop();
});

test('Not now hides it for that daemon version, across a remount, and not for a newer one', async () => {
  const r = await rig('1.6.0');
  await show(r, '1.4.0');
  await r.wrapper.find('.actions .secondary').trigger('click');
  expect(shown(r)).toBe(false);
  expect(r.storage.getItem('flux.oldBoxDismissed')).toBe('1.4.0');
  r.wrapper.unmount();
  const again = r.mountIt();
  await flushPromises();
  expect(again.find('.old').exists()).toBe(false);
  await show(r, '1.5.0');
  expect(again.find('.old').exists()).toBe(true);
  again.unmount();
  r.box.store.stop();
});

test('a dismissal covers older daemons too, so switching between two does not ask again', async () => {
  const r = await rig('1.6.0');
  await show(r, '1.5.0');
  await r.wrapper.find('.actions .secondary').trigger('click');
  await show(r, '1.4.0');
  expect(shown(r)).toBe(false);
  await show(r, '1.5.0');
  expect(shown(r)).toBe(false);
  r.wrapper.unmount();
  r.box.store.stop();
});

test('a stored dismissal that is not a version counts as none', async () => {
  const storage = memory();
  storage.setItem('flux.oldBoxDismissed', 'junk');
  const r = await rig('1.6.0', storage);
  await show(r, '1.5.0');
  expect(shown(r)).toBe(true);
  r.wrapper.unmount();
  r.box.store.stop();
});
