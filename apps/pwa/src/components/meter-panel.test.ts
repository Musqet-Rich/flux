import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { meterSignals } from '../meter/meter-signals.ts';
import MeterPanel from './MeterPanel.vue';

const reading = { lagMs: 140, domNodes: 3200, eventsPerSecond: 0.25, messages: 80 };

test('the dot takes the meter colour and the list shows each signal, a missing heap as blank', async () => {
  const wrapper = mount(MeterPanel, {
    props: { reading, level: 'amber', thresholds: meterSignals.defaults },
    attachTo: document.body,
  });
  expect(wrapper.find('[data-level]').attributes('data-level')).toBe('amber');
  expect(wrapper.find('button').attributes('aria-label')).toBe('Page health: amber');
  expect(wrapper.find('dl').exists()).toBe(false);
  await wrapper.find('button').trigger('click');
  const value = (name: string) => wrapper.find(`[data-signal="${name}"]`);
  expect(value('lagMs').text()).toBe('140 ms');
  expect(value('lagMs').classes()).toContain('amber');
  expect(value('domNodes').text()).toBe((3200).toLocaleString());
  expect(value('eventsPerSecond').text()).toBe('0.3 /s');
  expect(value('heapMb').text()).toBe('—');
  expect(value('heapMb').classes()).toContain('ok');
  wrapper.unmount();
});

test('before the first reading every signal is blank and the dot is fine', async () => {
  const wrapper = mount(MeterPanel, {
    props: { reading: null, level: 'ok', thresholds: meterSignals.defaults },
  });
  await wrapper.find('button').trigger('click');
  expect(wrapper.findAll('dd').map((d) => d.text())).toEqual(['—', '—', '—', '—', '—']);
  expect(wrapper.find('button').attributes('aria-label')).toBe('Page health: fine');
});
