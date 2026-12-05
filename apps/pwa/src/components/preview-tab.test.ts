import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import SessionPanel from './SessionPanel.vue';

// The panel strip's third tab (ADR 0044): Preview beside Changes and Files from a daemon that
// has it (`hello.preview`), lit on its own route; a daemon without it keeps the strip at two.
// The views are stubbed: this is about the strip.

const stubs = { ChangesView: true, FilesView: true, PreviewView: true };

const panel = async (flag: boolean, paned: boolean) => {
  const box = await pairedStore([], {
    hello: () => ({
      protocol: 1,
      daemon: 'box',
      sessions: [],
      ...(flag ? { preview: true } : {}),
    }),
  });
  await until(() => box.store.state.daemon === 'box');
  const wrapper = mount(SessionPanel, {
    props: { store: box.store, route: { name: 'changes', session: 's1' }, paned },
    global: { stubs },
  });
  return { box, wrapper };
};

const lit = (wrapper: Awaited<ReturnType<typeof panel>>['wrapper']) =>
  wrapper.findAll('.tab').map((t) => `${t.text()}:${String(t.attributes('aria-current'))}`);

test('a daemon with Preview gets a third tab that opens the preview route', async () => {
  const { box, wrapper } = await panel(true, false);
  expect(lit(wrapper)).toEqual(['Changes:page', 'Files:undefined', 'Preview:undefined']);
  await wrapper.findAll('.tab')[2]?.trigger('click');
  expect(wrapper.emitted('go')).toEqual([[{ name: 'preview', session: 's1' }]]);
  await wrapper.setProps({ route: { name: 'preview', session: 's1' } });
  expect(lit(wrapper)).toEqual(['Changes:undefined', 'Files:undefined', 'Preview:page']);
  expect(wrapper.findComponent({ name: 'PreviewView' }).props()).toMatchObject({
    session: 's1',
    paned: false,
  });
  box.store.stop();
});

test('a daemon without Preview keeps the strip at Changes and Files', async () => {
  const { box, wrapper } = await panel(false, true);
  expect(lit(wrapper)).toEqual(['Changes:page', 'Files:undefined']);
  box.store.stop();
});
