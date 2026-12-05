import type { SessionSummary } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { settingsFixture } from '../../test/settings-fixture.ts';
import { until } from '../../test/until.ts';
import NewSessionView from './NewSessionView.vue';

// The create form's parent picker (ADR 0042 § 17): only while the box takes the tree calls; the
// managers with room for a session, the field marshal alone for a `chain` Agent, none for a
// plain manager Agent; the pick sent as `parent`.

const s = (session: string, extra: Partial<SessionSummary> = {}): SessionSummary => ({
  session,
  title: `T ${session}`,
  repo: '/r',
  branch: 'b',
  harness: 'claude',
  state: 'idle',
  lastSeq: 0,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...extra,
});

const mountForm = async (
  hierarchy: boolean,
  sessions = [s('m', { chain: true }), s('g', { chain: true, parent: 'm' })],
) => {
  const box = await pairedStore([], {
    'repos.list': () => ({ repos: [{ path: '/repos/a', name: 'a', branches: ['main'] }] }),
    'settings.get': () =>
      settingsFixture({
        agents: [
          { name: 'general', manager: true },
          { name: 'boss', manager: true },
        ],
        chainAgents: ['general'],
      }),
    'sessions.create': (p) => s('s9', { repo: p.repo, branch: p.branch }),
    'agent.send': () => ({ seq: 1 }),
  });
  box.store.state.sessions = sessions;
  box.store.state.hierarchy = hierarchy;
  const wrapper = mount(NewSessionView, { props: { store: box.store } });
  await until(() => Reflect.get(wrapper.vm, 'agents').length === 2);
  await flushPromises();
  return { box, wrapper };
};

type Wrapper = Awaited<ReturnType<typeof mountForm>>['wrapper'];

const options = (wrapper: Wrapper): string[] =>
  wrapper.findAll('#new-parent option').map((o) => o.text());

test('no picker while the box does not take the tree calls', async () => {
  const { box, wrapper } = await mountForm(false);
  expect(wrapper.find('#new-parent').exists()).toBe(false);
  wrapper.unmount();
  box.store.stop();
});

test('lists the managers, the field marshal alone for a chain Agent, none for a plain one', async () => {
  const { box, wrapper } = await mountForm(true);
  expect(wrapper.get('label[for="new-parent"]').text()).toBe('Reports to (optional)');
  expect(options(wrapper)).toEqual(['Unassigned', 'T m', 'T g']);
  await wrapper.get('#new-agent').setValue('general');
  expect(wrapper.get('label[for="new-parent"]').text()).toBe('Make a general under');
  expect(options(wrapper)).toEqual(['T m']);
  expect(wrapper.get<HTMLSelectElement>('#new-parent').element.value).toBe('m');
  await wrapper.get('#new-agent').setValue('boss');
  expect(wrapper.find('#new-parent').exists()).toBe(false);
  wrapper.unmount();
  box.store.stop();
});

test('sends the pick as parent, kept while a plain manager Agent hides the picker', async () => {
  const { box, wrapper } = await mountForm(true);
  await wrapper.get('#new-parent').setValue('g');
  await wrapper.get('#new-agent').setValue('boss');
  await wrapper.get('#new-agent').setValue('');
  expect(wrapper.get<HTMLSelectElement>('#new-parent').element.value).toBe('g');
  await wrapper.get('#new-prompt').setValue('go');
  await wrapper.get('form').trigger('submit');
  await until(() => box.calls('agent.send').length === 1);
  expect(box.calls('sessions.create')[0]).toMatchObject({ parent: 'g' });
  wrapper.unmount();
  box.store.stop();
});

test('a chain Agent goes under the field marshal without a pick', async () => {
  const { box, wrapper } = await mountForm(true);
  await wrapper.get('#new-parent').setValue('g');
  await wrapper.get('#new-agent').setValue('general');
  expect(wrapper.get<HTMLSelectElement>('#new-parent').element.value).toBe('m');
  await wrapper.get('#new-prompt').setValue('go');
  await wrapper.get('form').trigger('submit');
  await until(() => box.calls('agent.send').length === 1);
  expect(box.calls('sessions.create')[0]).toMatchObject({ agent: 'general', parent: 'm' });
  wrapper.unmount();
  box.store.stop();
});

// The field marshal with its 8 generals: no room for another.
const full = [
  s('m', { chain: true }),
  ...['0', '1', '2', '3', '4', '5', '6', '7'].map((n) => s(`g${n}`, { chain: true, parent: 'm' })),
];

test.each([
  ['full', full],
  ['down', [s('m', { chain: true, down: true })]],
])('a chain Agent says so and holds Create while the field marshal is %s', async (_, fleet) => {
  const { box, wrapper } = await mountForm(true, fleet);
  await wrapper.get('#new-prompt').setValue('go');
  expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined();
  await wrapper.get('#new-agent').setValue('general');
  expect(wrapper.find('#new-parent').exists()).toBe(false);
  expect(wrapper.get('p.error').text()).toContain('The field marshal is full or down');
  expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined();
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(box.calls('sessions.create')).toEqual([]);
  wrapper.unmount();
  box.store.stop();
});

// Nothing holds Create when no open field marshal is in the way, or the box takes no tree calls.
test.each([
  ['a chain Agent, with no field marshal yet', 'general', true, [s('f')]],
  [
    'a chain Agent, the field marshal archived',
    'general',
    true,
    [s('m', { chain: true, archived: true })],
  ],
  ['a chain Agent, without the tree calls', 'general', false, full],
  ['a plain manager Agent, the field marshal full', 'boss', true, full],
  ['no Agent, the field marshal down', '', true, [s('m', { chain: true, down: true })]],
])('%s may start', async (_, agent, hierarchy, fleet) => {
  const { box, wrapper } = await mountForm(hierarchy, fleet);
  await wrapper.get('#new-prompt').setValue('go');
  await wrapper.get('#new-agent').setValue(agent);
  expect(wrapper.find('p.error').exists()).toBe(false);
  expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined();
  wrapper.unmount();
  box.store.stop();
});
