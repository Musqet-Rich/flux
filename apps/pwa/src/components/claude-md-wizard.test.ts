import { flushPromises, mount } from '@vue/test-utils';
import type { VueWrapper } from '@vue/test-utils';
import { expect, test } from 'vitest';

import type { PairedStore } from '../../test/paired-store.ts';
import { pairedStore } from '../../test/paired-store.ts';
import { settingsFixture } from '../../test/settings-fixture.ts';
import { until } from '../../test/until.ts';
import HarnessConfigEditor from './HarnessConfigEditor.vue';
import { settingsIndex } from './settings-index.ts';

// The starter wizard as the harness config editor shows it (claude-md-starter.ts holds the
// wording): offered for a blank CLAUDE.md, a draft until Save, never a write of its own.

const STARTER = `# Working with me

- Call me Rich.
- Keep answers short: lead with the answer, skip the preamble and the recap.
- Ask before anything destructive or outward-facing: deleting files or data, force-pushing or rewriting history, publishing, or sending anything on my behalf.
`;

// The box's CLAUDE.md is whatever `md.text` holds when settings are fetched.
const open = async (md: {
  text: string;
}): Promise<{ box: PairedStore; wrapper: VueWrapper; stop: () => void }> => {
  const box = await pairedStore([], {
    'settings.get': () =>
      settingsFixture({ harnessConfig: { claudeMd: md.text, settingsJson: '{}' } }),
    'settings.set': () =>
      settingsFixture({ harnessConfig: { claudeMd: STARTER, settingsJson: '{}' } }),
  });
  await box.store.refreshSettings();
  const wrapper = mount(HarnessConfigEditor, {
    props: { store: box.store },
    attachTo: document.body,
  });
  return {
    box,
    wrapper,
    stop: () => {
      wrapper.unmount();
      box.store.stop();
    },
  };
};

test('a whitespace-only file offers the wizard, whose answer is a draft until Save', async () => {
  const { box, wrapper, stop } = await open({ text: ' \n\n' });
  expect(wrapper.find('#harness-md').exists()).toBe(false);
  expect(wrapper.find('legend').text()).toBe('Start CLAUDE.md from a few questions');
  // Shown by itself, it leaves focus alone rather than scroll the settings screen to it.
  expect(document.activeElement).toBe(document.body);
  await wrapper.find('#wizard-name').setValue('Rich');
  await wrapper.find('#wizard-length').setValue('brief');
  await wrapper.find('.wizard-insert').trigger('click');
  const md = wrapper.find<HTMLTextAreaElement>('#harness-md');
  expect(md.element.value).toBe(STARTER);
  expect(document.activeElement).toBe(md.element);
  expect(wrapper.find('.dirty').text()).toBe('edited');
  expect(wrapper.find('.wizard').exists()).toBe(false);
  expect(box.calls('settings.set')).toEqual([]);
  await wrapper.find('form').trigger('submit');
  await until(() => box.store.state.settings?.harnessConfig.claudeMd === STARTER);
  await flushPromises();
  expect(box.calls('settings.set')).toEqual([{ harnessConfig: { claudeMd: STARTER } }]);
  expect(wrapper.find('.dirty').exists()).toBe(false);
  stop();
});

test('Skip leaves the blank editor, and the wizard can be asked for again', async () => {
  const { box, wrapper, stop } = await open({ text: '' });
  await wrapper.find('.wizard-skip').trigger('click');
  expect(wrapper.find<HTMLTextAreaElement>('#harness-md').element.value).toBe('');
  // Focus waits on the way back rather than on the textarea, so a phone's keyboard stays down.
  const reopen = wrapper.find('.wizard-open');
  expect(document.activeElement).toBe(reopen.element);
  expect(wrapper.find('.dirty').exists()).toBe(false);
  await reopen.trigger('click');
  // Asked for, it takes focus; return in the name moves on rather than submitting the form.
  const name = wrapper.find<HTMLInputElement>('#wizard-name');
  expect(document.activeElement).toBe(name.element);
  expect(name.element.value).toBe('');
  await name.setValue('Rich');
  await name.trigger('keydown', { key: 'Enter' });
  expect(document.activeElement).toBe(wrapper.find('#wizard-length').element);
  expect(wrapper.find('.wizard').exists()).toBe(true);
  // Asked for, Skip still closes it.
  await wrapper.find('.wizard-skip').trigger('click');
  expect(wrapper.find('.wizard').exists()).toBe(false);
  expect(document.activeElement).toBe(wrapper.find('.wizard-open').element);
  await wrapper.find('.wizard-open').trigger('click');
  await wrapper.find('#wizard-name').setValue('Rich');
  await wrapper.find('#wizard-length').setValue('brief');
  await wrapper.find('.wizard-insert').trigger('click');
  expect(wrapper.find<HTMLTextAreaElement>('#harness-md').element.value).toBe(STARTER);
  expect(wrapper.find('.wizard-open').exists()).toBe(false);
  expect(box.calls('settings.set')).toEqual([]);
  stop();
});

test('clearing an inserted draft does not reopen the wizard by itself', async () => {
  const { wrapper, stop } = await open({ text: '' });
  await wrapper.find('.wizard-insert').trigger('click');
  await wrapper.find('#harness-md').setValue('  ');
  expect(wrapper.find('.wizard').exists()).toBe(false);
  expect(wrapper.find('.wizard-open').exists()).toBe(true);
  stop();
});

test('nothing answered offers nothing to insert', async () => {
  const { wrapper, stop } = await open({ text: '' });
  await wrapper.find('.wizard input[type=checkbox]').setValue(false);
  expect(wrapper.find('.wizard-insert').attributes('disabled')).toBeDefined();
  await wrapper.find('#wizard-other').setValue('Be kind.');
  expect(wrapper.find('.wizard-insert').attributes('disabled')).toBeUndefined();
  stop();
});

test('a file with text offers no wizard, and one written elsewhere closes it', async () => {
  const md = { text: '' };
  const { box, wrapper, stop } = await open(md);
  const name = wrapper.find<HTMLInputElement>('#wizard-name');
  await name.setValue('Rich');
  name.element.focus();
  md.text = '# From the laptop\n';
  await box.store.refreshSettings();
  await flushPromises();
  expect(wrapper.find('.wizard').exists()).toBe(false);
  const textarea = wrapper.find<HTMLTextAreaElement>('#harness-md');
  expect(textarea.element.value).toBe('# From the laptop\n');
  // Focus it held moves to the file rather than falling to the page.
  expect(document.activeElement).toBe(textarea.element);
  expect(wrapper.find('.wizard-open').exists()).toBe(false);
  expect(wrapper.find('.dirty').exists()).toBe(false);
  stop();
});

test('a wizard asked for and closed by a write elsewhere does not spring back on clearing', async () => {
  const md = { text: '' };
  const { box, wrapper, stop } = await open(md);
  await wrapper.find('.wizard-skip').trigger('click');
  await wrapper.find('.wizard-open').trigger('click');
  md.text = '# From the laptop\n';
  await box.store.refreshSettings();
  await flushPromises();
  await wrapper.find('#harness-md').setValue('');
  expect(wrapper.find('.wizard').exists()).toBe(false);
  expect(wrapper.find('.wizard-open').exists()).toBe(true);
  stop();
});

test('a file that was ever non-blank does not bring the wizard back once emptied', async () => {
  const md = { text: '# Old\n' };
  const { box, wrapper, stop } = await open(md);
  expect(wrapper.find('.wizard').exists()).toBe(false);
  await wrapper.find('#harness-md').setValue('');
  expect(wrapper.find('.wizard').exists()).toBe(false);
  md.text = '';
  await box.store.refreshSettings();
  await flushPromises();
  expect(wrapper.find('.wizard').exists()).toBe(false);
  expect(wrapper.find('#harness-md').exists()).toBe(true);
  stop();
});

test('the settings search finds the section by the wizard', () => {
  expect(settingsIndex.search('starter wizard')?.has('harness-config')).toBe(true);
});

test('a save in flight disables the wizard', async () => {
  const { box, wrapper, stop } = await open({ text: '' });
  await wrapper.find('#harness-json').setValue('{"a":1}');
  await wrapper.find('form').trigger('submit');
  expect(wrapper.find('.wizard').attributes('disabled')).toBeDefined();
  await until(() => box.store.state.settings?.harnessConfig.claudeMd === STARTER);
  await flushPromises();
  // This box answers the save with a CLAUDE.md of its own, which the blank editor follows.
  expect(wrapper.find('.wizard').exists()).toBe(false);
  expect(wrapper.find<HTMLTextAreaElement>('#harness-md').element.value).toBe(STARTER);
  stop();
});
