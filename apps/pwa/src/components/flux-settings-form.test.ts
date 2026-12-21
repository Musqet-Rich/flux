import type { Settings } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { settingsFixture } from '../../test/settings-fixture.ts';
import { until } from '../../test/until.ts';
import FluxSettingsForm from './FluxSettingsForm.vue';

test('shows the settings, enables Save once edited, sends the form and shows env read-only', async () => {
  let current: Settings = settingsFixture();
  const box = await pairedStore([], {
    hello: () => ({ protocol: 1, daemon: 'box', sessions: [], agents: ['claude', 'pi'] }),
    'settings.get': () => current,
    'settings.set': (p) => {
      current = { ...current, flux: { ...current.flux, ...p.flux } };
      return current;
    },
  });
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  expect(wrapper.find('.hint').text()).toBe('Loading…');
  await box.store.refreshSettings();
  await flushPromises();
  const submit = wrapper.find('button[type=submit]');
  expect(submit.text()).toBe('Saved');
  expect(submit.attributes('disabled')).toBeDefined();
  expect(wrapper.find<HTMLInputElement>('#flux-repos').element.value).toBe('/home/flux/repos');
  expect(wrapper.findAll('.env dd').map((d) => d.text())).toEqual([
    'https://relay.example',
    '/home/flux/.flux',
    'flux@box',
    'mailto:ops@example.com',
    'claude',
  ]);
  // The version rows are read-only; the hello mock sends no version, so the daemon's reads
  // `unknown` (an older daemon), and this app's own build version is always a non-empty string.
  expect(wrapper.findAll('.versions dt').map((d) => d.text())).toEqual([
    'Daemon version',
    'App version',
  ]);
  const versions = wrapper.findAll('.versions dd').map((d) => d.text());
  expect(versions[0]).toBe('unknown');
  expect(versions[1]).not.toBe('');
  await wrapper.find('#flux-repos').setValue('/srv/repos');
  await wrapper.find('#flux-harness').setValue('pi');
  await wrapper.findAll('.trigger input')[2]?.setValue(true);
  expect(submit.text()).toBe('Save changes');
  expect(submit.attributes('disabled')).toBeUndefined();
  await wrapper.find('form').trigger('submit');
  await until(() => box.store.state.settings?.flux.reposDir === '/srv/repos');
  await flushPromises();
  expect(box.calls('settings.set')).toEqual([
    { flux: { reposDir: '/srv/repos', defaultHarness: 'pi', notifyOnDone: true } },
  ]);
  expect(submit.text()).toBe('Saved');
  box.store.stop();
});

const checked = { current: '1.0.0', latest: '1.2.0', available: true, verified: true };

test('offers a verified update from the box check, then shows progress and a failure', async () => {
  const box = await pairedStore([], {
    hello: () => ({ protocol: 2, daemon: 'box', sessions: [], version: '1.0.0' }),
    'settings.get': () => settingsFixture(),
    'daemon.checkUpdate': () => checked,
    'daemon.update': () => ({}),
  });
  await box.store.refreshSettings();
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await until(() => box.store.state.updateCheck !== null);
  await flushPromises();
  expect(wrapper.find('.update-status').text()).toContain('Update available: 1.2.0 · verified');
  const button = wrapper.find('.update-btn');
  expect(button.exists()).toBe(true);
  expect(button.attributes('disabled')).toBeUndefined();
  await button.trigger('click');
  await until(() => box.calls('daemon.update').length === 1);
  await flushPromises();
  expect(box.calls('daemon.update')).toEqual([{ version: '1.2.0' }]);
  expect(box.store.state.update.target).toBe('1.2.0');
  expect(wrapper.find('.update-btn').exists()).toBe(false);
  expect(wrapper.find('.update .hint').text()).toContain('Updating');
  await box.relay.ephemeral({ type: 'update.failed', reason: 'download_failed' });
  await until(() => box.store.state.update.failed === 'download_failed');
  await flushPromises();
  expect(wrapper.find('.update-error').text()).toContain('download_failed');
  box.store.stop();
});

// ADR 0048: while the box waits for busy sessions it says so, even to a device that connected
// meanwhile, and "Update now" asks it to go ahead.
test('shows the wait for busy sessions and offers to update now', async () => {
  const box = await pairedStore([], {
    hello: () => ({ protocol: 2, daemon: 'box', sessions: [], version: '1.0.0' }),
    'settings.get': () => settingsFixture(),
    'daemon.checkUpdate': () => checked,
    'daemon.update': () => ({}),
  });
  await box.store.refreshSettings();
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  const until10 = new Date(2026, 11, 5, 10, 10).toISOString();
  const drain = { type: 'update.progress', phase: 'draining', target: '1.2.0', busy: 2 } as const;
  await box.relay.ephemeral({ ...drain, until: until10 });
  await until(() => box.store.state.update.drain !== null);
  await flushPromises();
  expect(box.store.state.update.target).toBe('1.2.0');
  expect(wrapper.find('.update .hint').text()).toContain('waiting for 2 busy sessions to finish');
  await wrapper.find('.update-now').trigger('click');
  await until(() => box.calls('daemon.update').length === 1);
  expect(box.calls('daemon.update')).toEqual([{ version: '1.2.0', now: true }]);
  await box.relay.ephemeral({ type: 'update.progress', phase: 'installing' });
  await until(() => box.store.state.update.phase === 'installing');
  await flushPromises();
  expect(box.store.state.update.drain).toBeNull();
  expect(wrapper.find('.update-now').exists()).toBe(false);
  box.store.stop();
});

test('shows up to date when the box has nothing newer', async () => {
  const box = await pairedStore([], {
    'settings.get': () => settingsFixture(),
    'daemon.checkUpdate': () => ({
      current: '1.2.0',
      latest: '1.2.0',
      available: false,
      verified: null,
      reason: 'up_to_date',
    }),
  });
  await box.store.refreshSettings();
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await until(() => box.store.state.updateCheck !== null);
  await flushPromises();
  expect(wrapper.find('.update-current').text()).toBe('Up to date (1.2.0)');
  expect(wrapper.find('.update-btn').exists()).toBe(false);
  box.store.stop();
});

test('shows an available release but disables the button when the box could not verify it', async () => {
  const box = await pairedStore([], {
    'settings.get': () => settingsFixture(),
    'daemon.checkUpdate': () => ({
      current: '1.0.0',
      latest: '1.3.0',
      available: true,
      verified: false,
      reason: 'bad_signature',
    }),
  });
  await box.store.refreshSettings();
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await until(() => box.store.state.updateCheck !== null);
  await flushPromises();
  expect(wrapper.find('.update-status').text()).toContain('cannot verify (bad_signature)');
  expect(wrapper.find('.update-btn').attributes('disabled')).toBeDefined();
  box.store.stop();
});

test('degrades to a quiet notice when the daemon is too old to check', async () => {
  const box = await pairedStore([], {
    'settings.get': () => settingsFixture(),
    'settings.set': () => settingsFixture(),
  });
  await box.store.refreshSettings();
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await until(() => box.store.state.updateCheck !== null);
  await flushPromises();
  expect(wrapper.find('.update-unavailable').text()).toBe("Couldn't check for updates.");
  expect(wrapper.find('.update-btn').exists()).toBe(false);
  box.store.stop();
});

test('an unsaved edit survives the other section saving', async () => {
  const box = await pairedStore([], {
    'settings.get': () => settingsFixture(),
    'settings.set': () =>
      settingsFixture({
        flux: { ...settingsFixture().flux, notifyOnDone: true },
        harnessConfig: { claudeMd: 'new', settingsJson: '{}' },
      }),
  });
  await box.store.refreshSettings();
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await wrapper.find('#flux-repos').setValue('/typing');
  await box.store.saveSettings({ harnessConfig: { claudeMd: 'new' } });
  await flushPromises();
  expect(wrapper.find<HTMLInputElement>('#flux-repos').element.value).toBe('/typing');
  expect(wrapper.findAll<HTMLInputElement>('.trigger input')[2]?.element.checked).toBe(true);
  expect(wrapper.find('button[type=submit]').text()).toBe('Save changes');
  box.store.stop();
});

// ADR 0042 § 20: the context thresholds, in thousands of tokens, only from a box that takes them
// (`hello.context`); both go together, and a pair the box would refuse keeps Save off.
test('the context thresholds show only for a box that takes them, and save as a pair', async () => {
  let current: Settings = settingsFixture({
    flux: { ...settingsFixture().flux, contextHighTokens: 150_000, contextRedTokens: 300_000 },
  });
  const box = await pairedStore([], {
    hello: () => ({ protocol: 1, daemon: 'box', sessions: [], context: true }),
    'settings.get': () => current,
    'settings.set': (p) => {
      current = { ...current, flux: { ...current.flux, ...p.flux } };
      return current;
    },
  });
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await until(() => box.store.state.contextSettings);
  await box.store.refreshSettings();
  await flushPromises();
  const high = wrapper.find<HTMLInputElement>('#flux-context-high');
  const red = wrapper.find<HTMLInputElement>('#flux-context-red');
  const submit = wrapper.find('button[type=submit]');
  expect([high.element.value, red.element.value]).toEqual(['150', '300']);
  await red.setValue('140');
  expect(wrapper.find('.problem').text()).toBe('Red must be above amber.');
  expect(submit.attributes('disabled')).toBeDefined();
  expect(red.attributes('aria-invalid')).toBe('true');
  expect(high.attributes('aria-describedby')).toBe('flux-context-problem');
  await red.setValue('');
  expect(wrapper.find('.problem').text()).toBe('Enter both thresholds in thousands of tokens.');
  await red.setValue('400');
  expect(wrapper.find('.problem').exists()).toBe(false);
  expect(red.attributes('aria-invalid')).toBe('false');
  expect(red.attributes('aria-describedby')).toBeUndefined();
  expect(submit.attributes('disabled')).toBeUndefined();
  await wrapper.find('form').trigger('submit');
  await until(() => box.calls('settings.set').length === 1);
  expect(box.calls('settings.set')).toEqual([
    { flux: { contextHighTokens: 150_000, contextRedTokens: 400_000 } },
  ]);
  box.store.stop();
});

// ADR 0063 § 6.5: the stop mark sits beside the pair, is judged against amber once typed, and goes
// only when changed; a box that sends none shows no field and is never sent one.
test('the stop mark shows when the box sends it and saves with the thresholds', async () => {
  let current: Settings = settingsFixture({
    flux: {
      ...settingsFixture().flux,
      contextHighTokens: 150_000,
      contextRedTokens: 300_000,
      contextDenyTokens: 200_000,
    },
  });
  const box = await pairedStore([], {
    hello: () => ({ protocol: 1, daemon: 'box', sessions: [], context: true }),
    'settings.get': () => current,
    'settings.set': (p) => {
      current = { ...current, flux: { ...current.flux, ...p.flux } };
      return current;
    },
  });
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await until(() => box.store.state.contextSettings);
  await box.store.refreshSettings();
  await flushPromises();
  const deny = wrapper.find<HTMLInputElement>('#flux-context-deny');
  const submit = wrapper.find('button[type=submit]');
  expect(deny.element.value).toBe('200');
  await deny.setValue('150');
  expect(wrapper.find('.problem').text()).toBe('Stop tools must be above amber.');
  expect(submit.attributes('disabled')).toBeDefined();
  expect(deny.attributes('aria-invalid')).toBe('true');
  await deny.setValue('');
  expect(wrapper.find('.problem').text()).toBe('Enter where tools stop in thousands of tokens.');
  await deny.setValue('250');
  expect(wrapper.find('.problem').exists()).toBe(false);
  await wrapper.find('form').trigger('submit');
  await until(() => box.calls('settings.set').length === 1);
  expect(box.calls('settings.set')).toEqual([
    { flux: { contextHighTokens: 150_000, contextRedTokens: 300_000, contextDenyTokens: 250_000 } },
  ]);
  await flushPromises();
  expect(wrapper.find<HTMLInputElement>('#flux-context-deny').element.value).toBe('250');
  box.store.stop();
});

test('an untouched stop mark neither blocks raising amber past it nor is sent', async () => {
  const box = await pairedStore([], {
    hello: () => ({ protocol: 1, daemon: 'box', sessions: [], context: true }),
    'settings.get': () =>
      settingsFixture({
        flux: {
          ...settingsFixture().flux,
          contextHighTokens: 150_000,
          contextRedTokens: 300_000,
          contextDenyTokens: 200_000,
        },
      }),
    'settings.set': () => settingsFixture(),
  });
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await until(() => box.store.state.contextSettings);
  await box.store.refreshSettings();
  await flushPromises();
  await wrapper.find('#flux-context-high').setValue('210');
  expect(wrapper.find('.problem').exists()).toBe(false);
  await wrapper.find('form').trigger('submit');
  await until(() => box.calls('settings.set').length === 1);
  expect(box.calls('settings.set')).toEqual([
    { flux: { contextHighTokens: 210_000, contextRedTokens: 300_000 } },
  ]);
  box.store.stop();
});

test('a box that sends no stop mark shows no field and a threshold change goes without it', async () => {
  const box = await pairedStore([], {
    hello: () => ({ protocol: 1, daemon: 'box', sessions: [], context: true }),
    'settings.get': () =>
      settingsFixture({
        flux: { ...settingsFixture().flux, contextHighTokens: 150_000, contextRedTokens: 300_000 },
      }),
    'settings.set': () => settingsFixture(),
  });
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await until(() => box.store.state.contextSettings);
  await box.store.refreshSettings();
  await flushPromises();
  expect(wrapper.find('#flux-context-deny').exists()).toBe(false);
  await wrapper.find('#flux-context-red').setValue('350');
  await wrapper.find('form').trigger('submit');
  await until(() => box.calls('settings.set').length === 1);
  expect(box.calls('settings.set')).toEqual([
    { flux: { contextHighTokens: 150_000, contextRedTokens: 350_000 } },
  ]);
  box.store.stop();
});

test('a box from before context tracking shows no thresholds and never sends them', async () => {
  const box = await pairedStore([], {
    'settings.get': () => settingsFixture(),
    'settings.set': () => settingsFixture(),
  });
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await box.store.refreshSettings();
  await flushPromises();
  expect(wrapper.find('#flux-context-high').exists()).toBe(false);
  await wrapper.find('#flux-repos').setValue('/srv/repos');
  await wrapper.find('form').trigger('submit');
  await until(() => box.calls('settings.set').length === 1);
  expect(box.calls('settings.set')).toEqual([{ flux: { reposDir: '/srv/repos' } }]);
  box.store.stop();
});

// Values off the thousand (set by another device, or the box's own) read rounded, and stand for
// the box's numbers while untouched, so 200,400 against 200,600 is not refused as equal.
test('thresholds off the thousand are judged as stored, not as shown', async () => {
  let current: Settings = settingsFixture({
    flux: { ...settingsFixture().flux, contextHighTokens: 200_400, contextRedTokens: 200_600 },
  });
  const box = await pairedStore([], {
    hello: () => ({ protocol: 1, daemon: 'box', sessions: [], context: true }),
    'settings.get': () => current,
    'settings.set': (p) => {
      current = { ...current, flux: { ...current.flux, ...p.flux } };
      return current;
    },
  });
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await until(() => box.store.state.contextSettings);
  await box.store.refreshSettings();
  await flushPromises();
  expect(wrapper.find<HTMLInputElement>('#flux-context-high').element.value).toBe('200');
  expect(wrapper.find<HTMLInputElement>('#flux-context-red').element.value).toBe('201');
  expect(wrapper.find('.problem').exists()).toBe(false);
  await wrapper.find('#flux-repos').setValue('/srv/repos');
  expect(wrapper.find('button[type=submit]').attributes('disabled')).toBeUndefined();
  await wrapper.find('form').trigger('submit');
  await until(() => box.calls('settings.set').length === 1);
  expect(box.calls('settings.set')).toEqual([{ flux: { reposDir: '/srv/repos' } }]);
  box.store.stop();
});

// The routing kill switch (ADR 0042 § 15): only from a box that takes the tree calls.
test('the routing switch shows only behind hello.hierarchy and saves flux.routing', async () => {
  let current: Settings = settingsFixture({ flux: { ...settingsFixture().flux, routing: true } });
  const box = await pairedStore([], {
    'settings.get': () => current,
    'settings.set': (p) => {
      current = { ...current, flux: { ...current.flux, ...p.flux } };
      return current;
    },
  });
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await box.store.refreshSettings();
  await flushPromises();
  expect(wrapper.find('input.routing').exists()).toBe(false);
  box.store.state.hierarchy = true;
  await flushPromises();
  const routing = wrapper.find<HTMLInputElement>('input.routing');
  expect(routing.element.checked).toBe(true);
  await routing.setValue(false);
  await wrapper.find('form').trigger('submit');
  await until(() => box.calls('settings.set').length === 1);
  expect(box.calls('settings.set')).toEqual([{ flux: { routing: false } }]);
  box.store.stop();
});

// A search that finds only the routing switch shows no Save from a box that does not offer it.
test('searching for routing shows no Save while the switch is not offered', async () => {
  const box = await pairedStore([], { 'settings.get': () => settingsFixture() });
  const visible = new Set(['flux', 'flux-routing']);
  const wrapper = mount(FluxSettingsForm, {
    props: { store: box.store, visible },
    attachTo: document.body,
  });
  await box.store.refreshSettings();
  await flushPromises();
  expect(wrapper.find('button[type=submit]').isVisible()).toBe(false);
  box.store.state.hierarchy = true;
  await flushPromises();
  expect(wrapper.find('button[type=submit]').isVisible()).toBe(true);
  wrapper.unmount();
  box.store.stop();
});

// The ask-tool switch: only from a box that sends `askTool`, since an older one refuses the key.
test('the ask-tool switch shows only when the box sends askTool and saves flux.askTool', async () => {
  let current: Settings = settingsFixture();
  const box = await pairedStore([], {
    'settings.get': () => current,
    'settings.set': (p) => {
      current = { ...current, flux: { ...current.flux, ...p.flux } };
      return current;
    },
  });
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await box.store.refreshSettings();
  await flushPromises();
  expect(wrapper.find('input.ask-tool').exists()).toBe(false);
  current = settingsFixture({ flux: { ...settingsFixture().flux, askTool: true } });
  await box.store.refreshSettings();
  await flushPromises();
  const ask = wrapper.find<HTMLInputElement>('input.ask-tool');
  expect(ask.element.checked).toBe(true);
  expect(wrapper.find('[data-setting="flux-ask-tool"]').text()).toMatch(
    /^Ask tool \(flux_ask\)[^]*flux_ask[^]*blocked[^]*started or restarted after the change\.$/u,
  );
  await ask.setValue(false);
  await wrapper.find('form').trigger('submit');
  await until(() => box.calls('settings.set').length === 1);
  expect(box.calls('settings.set')).toEqual([{ flux: { askTool: false } }]);
  box.store.stop();
});
