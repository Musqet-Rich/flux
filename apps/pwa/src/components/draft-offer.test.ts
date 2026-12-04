import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import Composer from './Composer.vue';

const setup = async () => {
  const box = await pairedStore([], { 'agent.send': () => ({ seq: 9 }) });
  const props = {
    store: box.store,
    session: 's1',
    comments: [],
    reply: null,
    hint: '',
    busy: false,
  };
  const wrapper = mount(Composer, { props, attachTo: document.body });
  return { ...box, wrapper };
};

// The operator's dropped messages (ADR 0042 § 20) are offered above the box: Restore puts one
// back in it and hides it while the box holds it, one at a time; Dismiss stops offering it here.
test('a dropped message is offered above the box, restored into it or dismissed', async () => {
  const { store, wrapper } = await setup();
  const offers = [
    { seq: 3, text: 'first try\nmore', attachments: [], reason: 'interrupt' },
    { seq: 7, text: 'second', attachments: [], reason: 'daemon restarted' },
  ];
  await wrapper.setProps({ offers });
  const rows = wrapper.findAll('.offer');
  expect(rows.map((r) => r.find('.why').text())).toEqual([
    'Not delivered, the agent was stopped:',
    'Not delivered, the daemon restarted:',
  ]);
  expect(rows[0]?.find('.line').text()).toBe('first try');
  expect(rows[0]?.find('button.restore').attributes('aria-label')).toBe('Restore: first try');
  expect(wrapper.find('.busy').exists()).toBe(false);
  await rows[0]?.find('button.restore').trigger('click');
  await flushPromises();
  expect(wrapper.find('textarea').element.value).toBe('first try\nmore');
  expect(store.composer('s1').draftOf).toBe(3);
  // Hidden while the box holds it; the other cannot be restored until it goes, and says why.
  expect(wrapper.findAll('.offer').map((r) => r.find('.line').text())).toEqual(['second']);
  const other = wrapper.find('.offer button.restore');
  expect(other.attributes('disabled')).toBeDefined();
  expect(other.attributes('aria-describedby')).toBe('draft-offer-busy');
  expect(wrapper.find('#draft-offer-busy').text()).toBe(
    'Send or clear the restored message to restore another.',
  );
  // Emptied by hand, the box no longer holds it: the offer is back, and either can be restored.
  await wrapper.find('textarea').setValue('');
  await flushPromises();
  expect(store.composer('s1').draftOf).toBeUndefined();
  expect(wrapper.findAll('.offer')).toHaveLength(2);
  expect(wrapper.find('.offer button.restore').attributes('disabled')).toBeUndefined();
  await wrapper.find('.offer button[aria-label="Dismiss: second"]').trigger('click');
  await until(() => store.draftDismissed('s1', 7));
  await flushPromises();
  expect(wrapper.findAll('.offer .line').map((l) => l.text())).toEqual(['first try']);
  wrapper.unmount();
  store.stop();
});
