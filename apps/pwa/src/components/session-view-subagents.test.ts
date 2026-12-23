import type { DOMWrapper, VueWrapper } from '@vue/test-utils';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import type { Handlers } from '../../test/fake-relay.ts';
import type { PairedStore } from '../../test/paired-store.ts';
import { pairedStore } from '../../test/paired-store.ts';
import { rowText } from '../../test/row-text.ts';
import { until } from '../../test/until.ts';
import SessionView from './SessionView.vue';

// Subagents on the session screen: each has its own chat, reached from its task note or the
// agents strip, with no composer (so Stop is the toolbar's); the strip folds per session.

// The rows of the agents strip as read: glyph, type and description with a space between.
const stripRows = (wrapper: VueWrapper): string[] =>
  wrapper.findAll('.agents .row').map((r) =>
    r
      .findAll('span')
      .map((span) => span.text())
      .filter((text) => text !== '')
      .join(' '),
  );

// A subagent's chat has no composer, so its Stop is the toolbar's.
test('a running agent viewed from a subagent chat is stopped from the toolbar', async () => {
  const box = await pairedStore([], { 'agent.interrupt': () => ({}) });
  const { store, relay, event } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1'] !== undefined);
  await relay.emit(event(1, 'session.state', { state: 'running' }));
  await relay.emit(
    event(2, 'task.started', {
      taskId: 't1',
      toolUseId: 'u1',
      description: 'List files',
      background: false,
      agentType: 'Explore',
    }),
  );
  await until(() => store.state.logs['s1']?.lastSeq === 2);
  await flushPromises();
  await wrapper.findAll('.agents .row')[1]?.trigger('click');
  await flushPromises();
  expect(wrapper.find('.composer').exists()).toBe(false);
  await wrapper.find('.toolbar button[aria-label="Stop"]').trigger('click');
  await until(() => box.calls('agent.interrupt').length === 1);
  store.stop();
});

const started = (taskId: string, toolUseId: string, description: string): unknown => ({
  taskId,
  toolUseId,
  description,
  background: false,
  agentType: 'Explore',
});

// A row's first line: the disclosure's summary where there is one, else the whole row.
const heading = (item: DOMWrapper<Element>): string =>
  item.find('summary').exists() ? item.find('summary').text() : rowText(item);

// A session whose agent has spawned one subagent that has done one thing so far.
const withSubagent = async (
  handlers: Handlers = {},
): Promise<{ box: PairedStore; wrapper: VueWrapper }> => {
  const box = await pairedStore([], handlers);
  const { store, relay, event } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1'] !== undefined);
  await relay.emit(event(1, 'session.state', { state: 'running' }));
  await relay.emit(
    event(2, 'tool.start', { toolId: 'u1', name: 'Agent', input: {}, summary: 'Agent: ls' }),
  );
  await relay.emit(event(3, 'task.started', started('t1', 'u1', 'List files')));
  await relay.emit({ ...event(4, 'msg.user', { text: 'List the files' }), parent: 'u1' });
  await relay.emit({
    ...event(5, 'tool.start', { toolId: 'b', name: 'Bash', input: {}, summary: 'Bash: ls' }),
    parent: 'u1',
  });
  await relay.emit({ ...event(6, 'raw', { agent: 'claude', data: {} }), parent: 'u1' });
  await until(() => store.state.logs['s1']?.lastSeq === 6);
  await flushPromises();
  return { box, wrapper };
};

// A subagent's rows belong to its own chat: the strip appears with the first task, main keeps
// only the task note (tappable), and the subagent's chat shows its rows with a note in place
// of the composer, since nothing can be said to a subagent.
test('subagent events live in their own chat, reached from the task note', async () => {
  const { box, wrapper } = await withSubagent();
  expect(stripRows(wrapper)).toEqual(['main', 'Explore List files']);
  expect(wrapper.findAll('.item').map((i) => i.text())).toEqual([
    'Agent running',
    'Agent: ls',
    'Task: Explore · List files',
  ]);
  expect(wrapper.find('.composer').exists()).toBe(true);
  await wrapper.find('.item button.task').trigger('click');
  await flushPromises();
  expect(wrapper.findAll('.item').map((i) => rowText(i))).toEqual(['List the files', 'Bash: ls']);
  expect(wrapper.find('.composer').exists()).toBe(false);
  expect(wrapper.find('.aside .hint').text()).toBe('Messages go to main');
  expect(wrapper.findAll('.agents .row')[1]?.classes()).toContain('active');
  box.store.stop();
});

test('a task ending is said where the composer was, Back and the strip switch chats', async () => {
  const { box, wrapper } = await withSubagent();
  const { store, relay, event } = box;
  await wrapper.findAll('.agents .row')[1]?.trigger('click');
  await flushPromises();
  expect(wrapper.findAll('.item').length).toBe(2);
  await relay.emit(event(7, 'task.ended', { taskId: 't1', status: 'completed', summary: 'a, b' }));
  await relay.emit(event(8, 'msg.assistant', { text: 'done' }));
  await until(() => store.state.logs['s1']?.lastSeq === 8);
  await flushPromises();
  expect(wrapper.find('.aside .hint').text()).toBe('Task completed. Messages go to main');
  expect(stripRows(wrapper)[1]).toBe('Explore List files');
  await wrapper.find('.aside button').trigger('click');
  await flushPromises();
  expect(wrapper.findAll('.item').map((i) => heading(i))).toEqual([
    'Agent running',
    'Agent: ls',
    'Task: Explore · List files',
    'Task completed',
    'done',
  ]);
  expect(wrapper.find('.composer').exists()).toBe(true);
  await wrapper.findAll('.agents .row')[1]?.trigger('click');
  await flushPromises();
  expect(wrapper.findAll('.item').length).toBe(2);
  store.stop();
});

// The next message closes the turn: an ended task leaves the strip, which goes with it until a
// new task starts (a lone `main` row is noise); its note in main still opens its chat, and while that chat is open its row is back (highlighted) for Back.
test('an ended task leaves the strip on the next message, kept while its chat is open', async () => {
  const { box, wrapper } = await withSubagent();
  const { store, relay, event } = box;
  await relay.emit(event(7, 'task.ended', { taskId: 't1', status: 'completed', summary: 'a' }));
  await relay.emit(event(8, 'msg.user', { text: 'next' }));
  await until(() => store.state.logs['s1']?.lastSeq === 8);
  await flushPromises();
  expect(wrapper.find('.agents').exists()).toBe(false);
  await relay.emit(event(9, 'task.started', started('t2', 'u2', 'Read a.txt')));
  await until(() => store.state.logs['s1']?.lastSeq === 9);
  await flushPromises();
  expect(stripRows(wrapper)).toEqual(['main', 'Explore Read a.txt']);
  await wrapper.find('.item button.task').trigger('click');
  await flushPromises();
  expect(stripRows(wrapper)).toEqual(['main', 'Explore List files', 'Explore Read a.txt']);
  expect(wrapper.findAll('.agents .row')[1]?.classes()).toContain('active');
  await wrapper.find('.aside button').trigger('click');
  await flushPromises();
  expect(stripRows(wrapper)).toEqual(['main', 'Explore Read a.txt']);
  store.stop();
});

// Folding is per session and per device: the strip shrinks to one line naming the open chat and
// the count, opens again on a tap, and switching sessions and back keeps the fold.
test('the strip folds to one line for this session only, and opens again', async () => {
  const { box, wrapper } = await withSubagent();
  const { store } = box;
  await wrapper.find('.agents .fold').trigger('click');
  await until(() => store.state.foldedStrips.includes('s1'));
  await flushPromises();
  expect(stripRows(wrapper)).toEqual(['main 1 subagent, 1 running']);
  expect(wrapper.find('.agents .unfold').attributes('aria-expanded')).toBe('false');
  expect(wrapper.findAll('.item').length).toBe(3);
  await wrapper.setProps({ session: 's2' });
  await flushPromises();
  expect(store.state.foldedStrips).toEqual(['s1']);
  await wrapper.setProps({ session: 's1' });
  await flushPromises();
  await wrapper.find('.agents .unfold').trigger('click');
  await until(() => store.state.foldedStrips.length === 0);
  await flushPromises();
  expect(stripRows(wrapper)).toEqual(['main', 'Explore List files']);
  expect(wrapper.find('.agents .fold').attributes('aria-expanded')).toBe('true');
  store.stop();
});

// The composer is gone by the time the box answers, so it cannot say so itself.
test("a reply sent as a subagent's chat opens does not stay on the composer", async () => {
  const { box, wrapper } = await withSubagent({ 'agent.send': () => ({ seq: 8 }) });
  const { store, relay, event } = box;
  await relay.emit(event(7, 'msg.assistant', { text: 'A or B?' }));
  await until(() => store.state.logs['s1']?.lastSeq === 7);
  await flushPromises();
  await wrapper.find('.assistant .trigger').trigger('click');
  await wrapper.findAll('.assistant [role="menuitem"]')[1]?.trigger('click');
  await wrapper.find('textarea').setValue('B');
  await wrapper.find('form.row').trigger('submit');
  await wrapper.findAll('.agents .row')[1]?.trigger('click');
  expect(wrapper.find('.composer').exists()).toBe(false);
  await until(() => box.calls('agent.send').length === 1);
  await until(() => store.composer('s1').sending === undefined);
  await flushPromises();
  await wrapper.findAll('.agents .row')[0]?.trigger('click');
  expect(wrapper.find('.composer').exists()).toBe(true);
  expect(wrapper.find('.composer .reply').exists()).toBe(false);
  store.stop();
});
