import type { SessionSummary } from '@flux/protocol';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { pairedStore } from '../../test/paired-store.ts';
import { settingsFixture } from '../../test/settings-fixture.ts';
import { until } from '../../test/until.ts';
import NewSessionView from './NewSessionView.vue';

// The create form's parent picker (ADR 0042 § 17, ADR 0063 § 1): only while the box takes the
// tree calls; the Leads with room for a Builder, a plain manager Agent's too, and the Director
// alone for a `chain` Agent; the pick sent as `parent`.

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
          { name: 'lead', manager: true },
          { name: 'boss', manager: true },
        ],
        chainAgents: ['lead'],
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

test('lists the Leads, the Director alone for a chain Agent', async () => {
  const { box, wrapper } = await mountForm(true);
  expect(wrapper.get('label[for="new-parent"]').text()).toBe('Reports to (optional)');
  expect(options(wrapper)).toEqual(['Unassigned', 'T g']);
  await wrapper.get('#new-agent').setValue('lead');
  expect(wrapper.get('label[for="new-parent"]').text()).toBe('Make a Lead under');
  expect(options(wrapper)).toEqual(['T m']);
  expect(wrapper.get<HTMLSelectElement>('#new-parent').element.value).toBe('m');
  await wrapper.get('#new-agent').setValue('boss');
  expect(options(wrapper)).toEqual(['Unassigned', 'T g']);
  wrapper.unmount();
  box.store.stop();
});

test('sends the pick as parent, kept across an Agent change that still offers it', async () => {
  const { box, wrapper } = await mountForm(true);
  await wrapper.get('#new-parent').setValue('g');
  await wrapper.get('#new-agent').setValue('boss');
  expect(wrapper.get<HTMLSelectElement>('#new-parent').element.value).toBe('g');
  await wrapper.get('#new-prompt').setValue('go');
  await wrapper.get('form').trigger('submit');
  await until(() => box.calls('agent.send').length === 1);
  expect(box.calls('sessions.create')[0]).toMatchObject({ parent: 'g', agent: 'boss' });
  wrapper.unmount();
  box.store.stop();
});

test('a chain Agent goes under the Director without a pick', async () => {
  const { box, wrapper } = await mountForm(true);
  await wrapper.get('#new-parent').setValue('g');
  await wrapper.get('#new-agent').setValue('lead');
  expect(wrapper.get<HTMLSelectElement>('#new-parent').element.value).toBe('m');
  await wrapper.get('#new-prompt').setValue('go');
  await wrapper.get('form').trigger('submit');
  await until(() => box.calls('agent.send').length === 1);
  expect(box.calls('sessions.create')[0]).toMatchObject({ agent: 'lead', parent: 'm' });
  wrapper.unmount();
  box.store.stop();
});

// The Director with its 8 Leads: no room for another.
const full = [
  s('m', { chain: true }),
  ...['0', '1', '2', '3', '4', '5', '6', '7'].map((n) => s(`g${n}`, { chain: true, parent: 'm' })),
];

test.each([
  ['full', full],
  ['down', [s('m', { chain: true, down: true })]],
])('a chain Agent says so and holds Create while the Director is %s', async (_, fleet) => {
  const { box, wrapper } = await mountForm(true, fleet);
  await wrapper.get('#new-prompt').setValue('go');
  expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined();
  await wrapper.get('#new-agent').setValue('lead');
  expect(wrapper.find('#new-parent').exists()).toBe(false);
  expect(wrapper.get('p.error').text()).toContain('The Director is full or down');
  expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeDefined();
  await wrapper.get('form').trigger('submit');
  await flushPromises();
  expect(box.calls('sessions.create')).toEqual([]);
  wrapper.unmount();
  box.store.stop();
});

// Nothing holds Create when no open Director is in the way, or the box takes no tree calls.
test.each([
  ['a chain Agent, with no Director yet', 'lead', true, [s('f')]],
  ['a chain Agent, the Director archived', 'lead', true, [s('m', { chain: true, archived: true })]],
  ['a chain Agent, without the tree calls', 'lead', false, full],
  ['a plain manager Agent, the Director full', 'boss', true, full],
  ['no Agent, the Director down', '', true, [s('m', { chain: true, down: true })]],
])('%s may start', async (_, agent, hierarchy, fleet) => {
  const { box, wrapper } = await mountForm(hierarchy, fleet);
  await wrapper.get('#new-prompt').setValue('go');
  await wrapper.get('#new-agent').setValue(agent);
  expect(wrapper.find('p.error').exists()).toBe(false);
  expect(wrapper.get('button[type="submit"]').attributes('disabled')).toBeUndefined();
  wrapper.unmount();
  box.store.stop();
});
