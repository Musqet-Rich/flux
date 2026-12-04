import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { fakeScroller } from '../../test/fake-scroller.ts';
import { pairedStore } from '../../test/paired-store.ts';
import { until } from '../../test/until.ts';
import SessionView from './SessionView.vue';

// What the session screen shows while a turn runs: the thinking and Compacting indicators, the
// streaming bubble's Markdown, the PR link, and following the tail as rows arrive.

const pr = {
  provider: 'github',
  url: 'https://github.com/o/r/pull/19',
  repo: 'o/r',
  identifier: '19',
  action: 'created',
};

// A long think used to look like a hang; now the streaming bubble says so, with Claude's token
// estimate once it arrives, and the reply's first text takes its place.
test('shows the thinking indicator until text streams, and the PR link once one is published', async () => {
  const box = await pairedStore([]);
  const { store, relay, event } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1'] !== undefined);
  expect(wrapper.find('.streaming').exists()).toBe(false);
  await relay.ephemeral({ type: 'agent.thinking', session: 's1', active: true });
  await until(() => store.state.logs['s1']?.thinking !== null);
  await flushPromises();
  expect(wrapper.find('.streaming .thinking').text()).toBe('Thinking…');
  // The chosen spinner sits before the text while thinking.
  expect(wrapper.find('.streaming .thinking .loader').exists()).toBe(true);
  await relay.ephemeral({
    type: 'agent.thinking',
    session: 's1',
    active: true,
    estimatedTokens: 1250,
  });
  await until(() => store.state.logs['s1']?.thinking?.estimatedTokens === 1250);
  await flushPromises();
  expect(wrapper.find('.streaming .thinking').text()).toBe('Thinking… ~1.3k tokens');
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 1, text: 'Here' });
  await until(() => store.state.logs['s1']?.streaming === 'Here');
  await flushPromises();
  expect(wrapper.find('.streaming .thinking').exists()).toBe(false);
  // The spinner goes with the indicator once the reply's text arrives.
  expect(wrapper.find('.loader').exists()).toBe(false);
  expect(wrapper.find('.streaming').text()).toBe('Here');
  expect(wrapper.find('.toolbar .pr').exists()).toBe(false);
  await relay.emit(event(1, 'pr.published', pr));
  await until(() => store.state.logs['s1']?.lastSeq === 1);
  await flushPromises();
  const link = wrapper.find('.toolbar .pr');
  expect(link.text()).toBe('#19');
  expect(link.attributes('aria-label')).toBe('PR #19');
  expect(link.attributes()).toMatchObject({ href: pr.url, rel: 'noopener noreferrer' });
  expect(wrapper.find('.timeline a.link').text()).toBe('Pull request #19 created · o/r');
  store.stop();
});

// The compaction is a ~59s black box, so a running /compact turn draws an indeterminate indicator
// until the boundary lands, which then rules across the timeline. A bare `/compact` and a
// `/compact <focus>` (self-compaction via flux_compact) both drive it, so the gate is not an exact match.
for (const text of ['/compact', '/compact Preserve: keep the role']) {
  test(`shows a Compacting indicator while a "${text}" turn runs, gone after the boundary`, async () => {
    const box = await pairedStore([]);
    const { store, relay, event } = box;
    const wrapper = mount(SessionView, { props: { store, session: 's1' } });
    await until(() => store.state.logs['s1'] !== undefined);
    await relay.emit(event(1, 'session.state', { state: 'running' }));
    await until(() => store.state.sessions[0]?.state === 'running');
    await flushPromises();
    // Running, but no /compact turn yet: no indicator.
    expect(wrapper.find('.compacting').exists()).toBe(false);
    await relay.emit(event(2, 'msg.user', { text }));
    await until(() => store.state.logs['s1']?.lastSeq === 2);
    await flushPromises();
    expect(wrapper.find('.compacting').text()).toBe('Compacting…');
    expect(wrapper.find('.compacting .loader').exists()).toBe(true);
    await relay.emit(
      event(3, 'compact.boundary', {
        trigger: 'manual',
        preTokens: 60065,
        postTokens: 6202,
        durationMs: 59369,
        result: 'success',
      }),
    );
    await until(() => store.state.logs['s1']?.lastSeq === 3);
    await flushPromises();
    expect(wrapper.find('.compacting').exists()).toBe(false);
    expect(wrapper.find('.timeline .rule').text()).toBe(
      'Context compacted · 60k → 6.2k tokens · 59s',
    );
    store.stop();
  });
}

const { pin, scrollTo } = fakeScroller;

test('follows the tail only while at it, with a pill to catch up', async () => {
  const box = await pairedStore([], { 'agent.send': () => ({ seq: 9 }) });
  const { store, relay, event } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1'] !== undefined);
  const el = pin(wrapper.find<HTMLElement>('.timeline').element);
  await scrollTo(el, 800);
  await relay.emit(event(1, 'msg.assistant', { text: 'one' }));
  await until(() => store.state.logs['s1']?.lastSeq === 1);
  await flushPromises();
  expect(el.scrollTop).toBe(1000);
  expect(wrapper.find('.new-activity').exists()).toBe(false);
  await scrollTo(el, 0);
  await relay.emit(event(2, 'msg.assistant', { text: 'two' }));
  await relay.emit(event(3, 'raw', { agent: 'claude', data: {} }));
  await until(() => store.state.logs['s1']?.lastSeq === 3);
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 4, text: 'more' });
  await until(() => store.state.logs['s1']?.streaming === 'more');
  await flushPromises();
  expect(el.scrollTop).toBe(0);
  expect(wrapper.find('.new-activity').text()).toBe('1 new');
  await wrapper.find('.new-activity').trigger('click');
  await flushPromises();
  expect(el.scrollTop).toBe(1000);
  expect(wrapper.find('.new-activity').exists()).toBe(false);
  await scrollTo(el, 0);
  await relay.emit(event(4, 'msg.assistant', { text: 'three' }));
  await until(() => store.state.logs['s1']?.lastSeq === 4);
  await flushPromises();
  expect(wrapper.find('.new-activity').text()).toBe('1 new');
  await scrollTo(el, 790);
  expect(wrapper.find('.new-activity').exists()).toBe(false);
  await scrollTo(el, 0);
  await wrapper.find('textarea').setValue('go');
  await wrapper.find('form.row').trigger('submit');
  await until(() => box.calls('agent.send').length === 1);
  await flushPromises();
  expect(el.scrollTop).toBe(1000);
  store.stop();
});

// The delta buffer goes through the same Markdown pass as the final message: a fence that has
// not closed yet is already a code block, and closing it (or the reply landing) leaves the
// same block with no stray backticks.
test('the streaming bubble renders an open fence as a code block until it closes', async () => {
  const box = await pairedStore([]);
  const { store, relay, event } = box;
  const wrapper = mount(SessionView, { props: { store, session: 's1' } });
  await until(() => store.state.logs['s1'] !== undefined);
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 1, text: 'Run:\n```sh\nls -' });
  await until(() => store.state.logs['s1']?.streaming === 'Run:\n```sh\nls -');
  await flushPromises();
  expect(wrapper.find('.streaming p').text()).toBe('Run:');
  expect(wrapper.find('.streaming pre.open > code.language-sh').text()).toBe('ls -');
  expect(wrapper.find('.streaming').text()).not.toContain('`');
  await relay.ephemeral({ type: 'delta', session: 's1', forSeq: 1, text: 'la\n```\n' });
  await until(() => store.state.logs['s1']?.streaming === 'Run:\n```sh\nls -la\n```\n');
  await flushPromises();
  expect(wrapper.find('.streaming pre.open').exists()).toBe(false);
  expect(wrapper.find('.streaming pre > code.language-sh').text()).toBe('ls -la');
  expect(wrapper.find('.streaming').text()).not.toContain('`');
  await relay.emit(event(1, 'msg.assistant', { text: 'Run:\n```sh\nls -la\n```\n' }));
  await until(() => store.state.logs['s1']?.lastSeq === 1);
  await flushPromises();
  expect(wrapper.find('.streaming').exists()).toBe(false);
  expect(wrapper.find('.item.assistant pre > code.language-sh').text()).toBe('ls -la');
  store.stop();
});
