import type { Settings } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { settingsFixture } from '../../test/settings-fixture.ts';
import { until } from '../../test/until.ts';
import FluxSettingsForm from './FluxSettingsForm.vue';

// ADR 0060 § 3: quiet hours and the mute, only from a box that sends them. The box still sends
// the active window and the push delay, but they are unread since ADR 0061 § 4, so the form
// neither shows nor sends them.

const quiet = {
  quietHours: null,
  mutedUntil: null,
  activeWindowMinutes: 10,
  pushDelayMinutes: 15,
} as const;

afterEach(() => {
  vi.useRealTimers();
});

const served = (patch: Partial<Settings['flux']>): Settings =>
  settingsFixture({ flux: { ...settingsFixture().flux, ...patch } });

const setup = async (flux: Partial<Settings['flux']> = quiet) => {
  let current = served(flux);
  const box = await pairedStore([], {
    'settings.get': () => current,
    'settings.set': (p) => {
      current = { ...current, flux: { ...current.flux, ...p.flux } };
      return current;
    },
  });
  await box.store.refreshSettings();
  const wrapper = mount(FluxSettingsForm, { props: { store: box.store, visible: null } });
  await flushPromises();
  // What the box answers from now on, as if another device saved it.
  const serve = (patch: Partial<Settings['flux']>): void => {
    current = served({ ...flux, ...patch });
  };
  return { box, wrapper, serve };
};

test('an older box shows no quiet pushes, no mute and the old labels, and never sends them', async () => {
  const { box, wrapper } = await setup({});
  expect(wrapper.find('[data-setting="flux-quiet"]').exists()).toBe(false);
  expect(wrapper.find('.mute-toggle').exists()).toBe(false);
  expect(wrapper.find('.progress legend').exists()).toBe(false);
  expect(wrapper.find('#flux-ask-hint').exists()).toBe(false);
  expect(wrapper.findAll('.trigger span').map((t) => t.text())).toEqual([
    'the agent asks a question',
    'the agent goes idle',
    'the agent reports done or blocked',
  ]);
  await wrapper.find('#flux-repos').setValue('/srv/repos');
  await wrapper.find('form').trigger('submit');
  await until(() => box.calls('settings.set').length === 1);
  expect(box.calls('settings.set')).toEqual([{ flux: { reposDir: '/srv/repos' } }]);
  box.store.stop();
});

test('a box with quiet pushes labels idle and done as progress pushes', async () => {
  const { box, wrapper } = await setup();
  expect(wrapper.find('.progress legend').text()).toBe('Progress pushes (off by default)');
  expect(wrapper.findAll('.trigger span').map((t) => t.text())).toEqual([
    'an agent decides it needs me',
    'an agent goes idle',
    'an agent reports done',
  ]);
  box.store.stop();
});

test('the active window and the push delay are not shown', async () => {
  const { box, wrapper } = await setup();
  expect(wrapper.find('[data-setting="flux-quiet"]').exists()).toBe(true);
  expect(wrapper.find('#flux-active-window').exists()).toBe(false);
  expect(wrapper.find('#flux-push-delay').exists()).toBe(false);
  expect(wrapper.find('input[type=number]').exists()).toBe(false);
  box.store.stop();
});

// An untouched field follows the box when another device saves. Quiet hours off the defaults,
// so a form that kept them would show, and an edit put back, so one that compared the object by
// reference would.
test('quiet hours follow the box while untouched', async () => {
  const { box, wrapper, serve } = await setup({
    ...quiet,
    quietHours: { from: '01:00', to: '06:00' },
  });
  const value = (id: string): string => wrapper.get<HTMLInputElement>(id).element.value;
  const ids = ['#flux-quiet-from', '#flux-quiet-to'];
  expect(ids.map((id) => value(id))).toEqual(['01:00', '06:00']);
  // An edit put back leaves the field untouched in value, though it is a new object.
  await wrapper.find('#flux-quiet-from').setValue('02:00');
  await wrapper.find('#flux-quiet-from').setValue('01:00');
  serve({ quietHours: { from: '02:30', to: '05:00' } });
  await box.store.refreshSettings();
  await flushPromises();
  expect(ids.map((id) => value(id))).toEqual(['02:30', '05:00']);
  expect(wrapper.find('button[type=submit]').text()).toBe('Saved');
  box.store.stop();
});

test('quiet hours save alone, and a pair the box would refuse keeps Save off', async () => {
  const { box, wrapper } = await setup();
  const submit = wrapper.find('button[type=submit]');
  expect(wrapper.find('#flux-quiet-from').exists()).toBe(false);
  await wrapper.find('input.quiet-on').setValue(true);
  expect(wrapper.find('[data-setting="flux-quiet"]').text()).toContain('box time');
  await wrapper.find('#flux-quiet-from').setValue('07:00');
  expect(wrapper.find('.quiet .problem').text()).toBe(
    'Quiet hours must start and end at different times.',
  );
  expect(submit.attributes('disabled')).toBeDefined();
  await wrapper.find('#flux-quiet-from').setValue('23:30');
  expect(wrapper.find('.quiet .problem').exists()).toBe(false);
  await wrapper.find('form').trigger('submit');
  await until(() => box.store.state.settings?.flux.quietHours?.from === '23:30');
  // Only the field that changed, never the window settings the box still sends.
  expect(box.calls('settings.set')).toEqual([
    { flux: { quietHours: { from: '23:30', to: '07:00' } } },
  ]);
  await flushPromises();
  expect(submit.text()).toBe('Saved');
  await wrapper.find('input.quiet-on').setValue(false);
  await wrapper.find('form').trigger('submit');
  await until(() => box.calls('settings.set').length === 2);
  expect(box.calls('settings.set')[1]).toEqual({ flux: { quietHours: null } });
  box.store.stop();
});

test('a cleared time keeps Save off and marks both times', async () => {
  const { box, wrapper } = await setup();
  const submit = wrapper.find('button[type=submit]');
  await wrapper.find('input.quiet-on').setValue(true);
  await wrapper.find('#flux-quiet-to').setValue('');
  expect(wrapper.find('.quiet .problem').text()).toBe('Enter both quiet hours times.');
  for (const id of ['#flux-quiet-from', '#flux-quiet-to']) {
    const time = wrapper.get(id);
    expect(time.attributes('aria-invalid')).toBe('true');
    expect(time.attributes('aria-describedby')).toBe('flux-quiet-problem');
  }
  expect(submit.attributes('disabled')).toBeDefined();
  await wrapper.find('#flux-quiet-to').setValue('07:00');
  expect(wrapper.find('.quiet .problem').exists()).toBe(false);
  expect(wrapper.find('#flux-quiet-to').attributes('aria-invalid')).toBe('false');
  expect(wrapper.find('#flux-quiet-to').attributes('aria-describedby')).toBeUndefined();
  box.store.stop();
});

// An invalid edit is the operator's, mid-typing: the box saving elsewhere must not overwrite it.
// Never sent, it leaves the form's copy untouched, so the form follows the box underneath.
test('an edit the box would refuse is kept when the box changes underneath', async () => {
  const { box, wrapper, serve } = await setup({
    ...quiet,
    quietHours: { from: '01:00', to: '06:00' },
  });
  await wrapper.find('#flux-quiet-from').setValue('06:00');
  serve({ quietHours: { from: '02:00', to: '05:00' } });
  await box.store.refreshSettings();
  await flushPromises();
  expect(wrapper.get<HTMLInputElement>('#flux-quiet-from').element.value).toBe('06:00');
  expect(wrapper.get<HTMLInputElement>('#flux-quiet-to').element.value).toBe('06:00');
  expect(wrapper.find('.quiet .problem').text()).toBe(
    'Quiet hours must start and end at different times.',
  );
  // The form's copy took the box's new value, so it matches what is stored: Save is off for the
  // held problem, not for a difference.
  const submit = wrapper.get('button[type=submit]');
  expect(submit.text()).toBe('Saved');
  expect(submit.attributes('disabled')).toBeDefined();
  // Typing the box's new value back leaves nothing to save.
  await wrapper.find('#flux-quiet-from').setValue('02:00');
  await wrapper.find('#flux-quiet-to').setValue('05:00');
  expect(wrapper.find('.quiet .problem').exists()).toBe(false);
  expect(submit.text()).toBe('Saved');
  expect(submit.attributes('disabled')).toBeDefined();
  box.store.stop();
});

test('the ask toggle says that off also stops the box notices', async () => {
  const { box, wrapper } = await setup();
  const hint = wrapper.get('#flux-ask-hint');
  expect(hint.text()).toBe(
    "Off also stops the box's own notices, such as a restart, a storm or an escalation. Urgent pushes still ring.",
  );
  const toggle = wrapper.findAll('.trigger input')[0];
  expect(toggle?.attributes('aria-describedby')).toBe('flux-ask-hint');
  box.store.stop();
});

test('Mute 2h saves at once, shows until when, and the same button unmutes', async () => {
  // Only the clock is faked, and from the start, so the link never sees it jump; the relay's own
  // timers stay real.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-12T10:00:00Z'));
  const { box, wrapper } = await setup();
  const button = wrapper.find('.mute-toggle');
  expect(button.text()).toBe('Mute 2h');
  expect(button.attributes('aria-label')).toBe('Mute 2h: mute pushes for two hours');
  expect(wrapper.find('.muted').attributes('aria-live')).toBe('polite');
  await button.trigger('click');
  await until(() => typeof box.store.state.settings?.flux.mutedUntil === 'string');
  await flushPromises();
  expect(box.calls('settings.set')).toEqual([{ flux: { mutedUntil: '2026-12-12T12:00:00.000Z' } }]);
  expect(wrapper.find('.muted').text()).toMatch(/^Pushes muted until .+, except urgent ones$/u);
  expect(button.text()).toBe('Unmute');
  expect(button.attributes('aria-label')).toBe('Unmute pushes');
  // The form has nothing unsaved: the mute is not one of its fields.
  expect(wrapper.find('button[type=submit]').text()).toBe('Saved');
  await button.trigger('click');
  await until(() => box.store.state.settings?.flux.mutedUntil === null);
  await flushPromises();
  expect(box.calls('settings.set')[1]).toEqual({ flux: { mutedUntil: null } });
  expect(wrapper.find('.muted').text()).toBe('');
  expect(button.text()).toBe('Mute 2h');
  box.store.stop();
});

test('a mute that has run out reads as off', async () => {
  const { box, wrapper } = await setup({ ...quiet, mutedUntil: '2020-01-01T00:00:00Z' });
  expect(wrapper.find('.muted').text()).toBe('');
  expect(wrapper.find('.mute-toggle').text()).toBe('Mute 2h');
  box.store.stop();
});

test('a mute that ends on another day names the day', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 12, 23, 0));
  const ends = new Date(2026, 11, 13, 1, 0);
  const { box, wrapper } = await setup({ ...quiet, mutedUntil: ends.toISOString() });
  const day = ends.toLocaleDateString([], { weekday: 'short' });
  expect(wrapper.find('.muted').text()).toContain(`until ${day} `);
  box.store.stop();
});

test('the clock clears a mute that runs out while it is shown', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  vi.setSystemTime(new Date('2026-12-12T10:00:00Z'));
  const { box, wrapper } = await setup({ ...quiet, mutedUntil: '2026-12-12T10:00:20Z' });
  expect(wrapper.find('.mute-toggle').text()).toBe('Unmute');
  vi.advanceTimersByTime(30_000);
  await flushPromises();
  expect(wrapper.find('.muted').text()).toBe('');
  expect(wrapper.find('.mute-toggle').text()).toBe('Mute 2h');
  box.store.stop();
});
