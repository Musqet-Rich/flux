import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { meterThresholds } from '../meter/meter-thresholds.ts';
import MeterThresholds from './MeterThresholds.vue';

const fresh = () => {
  const map = new Map<string, string>();
  return meterThresholds.create({
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  });
};

test('a valid mark applies as it is typed; one that is refused says why and changes nothing', async () => {
  const thresholds = fresh();
  const wrapper = mount(MeterThresholds, { props: { thresholds } });
  const amber = wrapper.find('[data-mark="lagMs-amber"]');
  expect((amber.element as HTMLInputElement).value).toBe('100');
  await amber.setValue('50');
  expect(thresholds.current.value.lagMs).toEqual({ amber: 50, red: 300 });
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  await amber.setValue('400');
  expect(wrapper.find('[role="alert"]').text()).toBe('Red must be above amber.');
  expect(amber.attributes('aria-invalid')).toBe('true');
  expect(thresholds.current.value.lagMs).toEqual({ amber: 50, red: 300 });
  await wrapper.find('[data-mark="lagMs-red"]').setValue('500');
  expect(thresholds.current.value.lagMs).toEqual({ amber: 400, red: 500 });
  expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  await amber.setValue('');
  expect(wrapper.find('[role="alert"]').text()).toBe('Enter a number.');
});
