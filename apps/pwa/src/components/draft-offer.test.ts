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
// back in it, Dismiss stops offering it here, and either takes it off this device.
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
  await rows[0]?.find('button.restore').trigger('click');
  await until(() => store.composer('s1').text !== '');
  await flushPromises();
  expect(wrapper.find('textarea').element.value).toBe('first try\nmore');
  expect(store.composer('s1').draftOf).toBe(3);
  expect(wrapper.findAll('.offer').map((r) => r.find('.line').text())).toEqual(['second']);
  await wrapper.find('.offer button[aria-label="Dismiss"]').trigger('click');
  await until(() => store.draftDismissed('s1', 7));
  await flushPromises();
  expect(wrapper.find('.offer').exists()).toBe(false);
  // Emptied by hand, the box is no longer that message's resend.
  await wrapper.find('textarea').setValue('');
  await flushPromises();
  expect(store.composer('s1').draftOf).toBeUndefined();
  wrapper.unmount();
  store.stop();
});
