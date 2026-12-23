import type { EventPayloads, EventType, FluxEvent } from '@flux/protocol';
import type { VueWrapper } from '@vue/test-utils';
import { flushPromises, mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { fakeScroller } from '../../test/fake-scroller.ts';
import { rowText } from '../../test/row-text.ts';
import { logFold } from '../store/log-fold.ts';
import type { WakeTurn } from '../store/wake-turns.ts';
import { wakeTurns } from '../store/wake-turns.ts';
import SessionTimeline from './SessionTimeline.vue';

// The timeline draws its rows with each past run of tool calls behind a disclosure
// (fold-tool-runs.ts decides the runs): one line counting the calls, the rows inside once
// opened, and the run still being written flat. The scroller's geometry is pinned
// (test/fake-scroller): at the tail at 800, scrolled up at 0.

let seq = 0;
const ev = <T extends EventType>(type: T, payload: EventPayloads[T]): FluxEvent => ({
  seq: (seq += 1),
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});
const call = (ok: boolean): FluxEvent[] => [
  ev('tool.start', { toolId: 't', name: 'Bash', input: { c: 'ls' }, summary: 'Bash: ls' }),
  ev('tool.end', { toolId: 't', ok, summary: ok ? 'Bash ok' : 'Bash failed', output: 'x' }),
];

const mountTimeline = (rows: FluxEvent[]): VueWrapper<InstanceType<typeof SessionTimeline>> =>
  mount(SessionTimeline, {
    props: {
      rows,
      earlier: false,
      reveal: () => Promise.resolve(true),
      quoteOf: () => null,
      thumbs: {},
      fetchFile: () => Promise.resolve(new Blob([])),
      onMain: true,
      streaming: '',
      thinking: null,
      compacting: false,
      ask: null,
    },
  });

test('past tool calls sit behind one line; the trailing run stays flat', async () => {
  const rows = [
    ev('msg.assistant', { text: 'Looking.' }),
    ...call(true),
    ...call(false),
    ev('msg.assistant', { text: 'Found it.' }),
    ...call(true),
    ...call(true),
  ];
  const wrapper = mountTimeline(rows);
  const folds = wrapper.findAll('details.fold');
  expect(folds).toHaveLength(1);
  const [fold] = folds;
  expect(fold?.find('summary').text()).toBe('2 tool calls, 1 failed');
  expect(fold?.classes()).toContain('error');
  expect(fold?.findAll('.item.tool').map((item) => item.text())).toEqual([
    'Bash: ls',
    'Bash ok',
    'Bash: ls',
    'Bash failed',
  ]);
  // Only the trailing run's rows are the timeline's own children.
  const flat = wrapper.findAll('.timeline > .item');
  expect(flat.map((item) => item.classes().includes('tool'))).toEqual([
    false,
    false,
    true,
    true,
    true,
    true,
  ]);
  // The rows in a fold keep their own tap: the detail opens inside it.
  expect(fold?.find('.detail').exists()).toBe(false);
  await fold?.find('.item.tool .summary').trigger('click');
  expect(fold?.find('.detail').text()).toContain('"c": "ls"');
});

// The trailing run folds when the next row lands and the operator is at the tail, and is held
// flat while they are scrolled up into it, until they reach the tail again.
const trailing = (): FluxEvent[] => [
  ev('msg.assistant', { text: 'Looking.' }),
  ...call(true),
  ...call(true),
];
const landed = (): FluxEvent => ev('msg.assistant', { text: 'Found it.' });

test('at the tail, the next row folds the run and the window is trimmed', async () => {
  const rows = trailing();
  const wrapper = mountTimeline(rows);
  fakeScroller.pin(wrapper.find<HTMLElement>('.timeline').element);
  await wrapper.setProps({ rows: [...rows, landed()] });
  await flushPromises();
  expect(wrapper.findAll('details.fold')).toHaveLength(1);
  expect(wrapper.emitted('trim')).toHaveLength(1);
});

test('scrolled up into the run, it stays flat with its open detail until the tail is reached', async () => {
  const rows = trailing();
  const wrapper = mountTimeline(rows);
  const el = fakeScroller.pin(wrapper.find<HTMLElement>('.timeline').element);
  await fakeScroller.scrollTo(el, 0);
  await wrapper.findAll('.item.tool .summary')[2]?.trigger('click');
  expect(wrapper.findAll('.item.tool .detail')).toHaveLength(1);
  const next = [...rows, landed()];
  await wrapper.setProps({ rows: next });
  await flushPromises();
  expect(wrapper.findAll('details.fold')).toHaveLength(0);
  expect(wrapper.findAll('.item.tool .detail')).toHaveLength(1);
  expect(wrapper.find('.new-activity').text()).toBe('1 new');
  expect(wrapper.emitted('trim')).toBeUndefined();
  // More rows while still scrolled up are held too, whatever follows them.
  await wrapper.setProps({ rows: [...next, ...call(false), ...call(true), landed()] });
  await flushPromises();
  expect(wrapper.findAll('details.fold')).toHaveLength(0);
  expect(wrapper.find('.new-activity').text()).toBe('6 new');
  // The pill, a send or an answer jumps to the tail: that lifts the hold too.
  await wrapper.vm.jump();
  await flushPromises();
  expect(wrapper.findAll('details.fold').map((fold) => fold.find('summary').text())).toEqual([
    '2 tool calls',
    '2 tool calls, 1 failed',
  ]);
  expect(wrapper.find('.new-activity').exists()).toBe(false);
  expect(el.scrollTop).toBe(1000);
});

// The status bar gains a line once the box answers, between a session's cached rows and the ones
// its sync brings, and a phone's keyboard opens: either takes room from the timeline with no
// scroll, so the operator is still at the end and is kept there.
const atTheEnd = async () => {
  const rows = trailing();
  const wrapper = mountTimeline(rows);
  const el = fakeScroller.pin(wrapper.find<HTMLElement>('.timeline').element);
  await fakeScroller.scrollTo(el, 800);
  const land = async (): Promise<void> => {
    await wrapper.setProps({ rows: [...rows, landed()] });
    await flushPromises();
  };
  return { wrapper, el, land };
};

test('rows landing after the timeline lost room at its end are followed', async () => {
  const { wrapper, el, land } = await atTheEnd();
  fakeScroller.resize(el, 'clientHeight', 100);
  await land();
  expect(wrapper.find('.new-activity').exists()).toBe(false);
  expect(wrapper.emitted('trim')).toHaveLength(1);
  expect(el.scrollTop).toBe(1000);
});

test('scrolled up after the timeline lost room, the view stays put', async () => {
  const { wrapper, el, land } = await atTheEnd();
  fakeScroller.resize(el, 'clientHeight', 100);
  await fakeScroller.scrollTo(el, 760);
  await land();
  expect(wrapper.find('.new-activity').text()).toBe('1 new');
  expect(wrapper.emitted('trim')).toBeUndefined();
  expect(el.scrollTop).toBe(760);
});

// Back at the end of the smaller viewport, the room it once had no longer counts.
test('scrolled to the new end and up again by less than the room lost, the view stays put', async () => {
  const { wrapper, el, land } = await atTheEnd();
  fakeScroller.resize(el, 'clientHeight', 100);
  await fakeScroller.scrollTo(el, 900);
  await fakeScroller.scrollTo(el, 850);
  await land();
  expect(wrapper.find('.new-activity').text()).toBe('1 new');
  expect(el.scrollTop).toBe(850);
});

// Nor does the part of it they have scrolled back over.
test('scrolled down part of the room lost and up again, the view stays put', async () => {
  const { wrapper, el, land } = await atTheEnd();
  fakeScroller.resize(el, 'clientHeight', 50);
  await fakeScroller.scrollTo(el, 910);
  await fakeScroller.scrollTo(el, 820);
  await land();
  expect(wrapper.find('.new-activity').text()).toBe('1 new');
  expect(wrapper.emitted('trim')).toBeUndefined();
  expect(el.scrollTop).toBe(820);
});

test('content opened after scrolling down part of the room lost is not scrolled past', async () => {
  const { wrapper, el, land } = await atTheEnd();
  fakeScroller.resize(el, 'clientHeight', 50);
  await fakeScroller.scrollTo(el, 900);
  fakeScroller.resize(el, 'scrollHeight', 1100);
  await land();
  expect(wrapper.find('.new-activity').text()).toBe('1 new');
  expect(el.scrollTop).toBe(900);
});

// As a session opens: the jump to its end, then the lost room, before any scroll event.
test('room lost straight after a jump to the end is still the end', async () => {
  const rows = trailing();
  const wrapper = mountTimeline(rows);
  const el = fakeScroller.pin(wrapper.find<HTMLElement>('.timeline').element);
  await wrapper.vm.jump();
  el.scrollTop = 800;
  fakeScroller.resize(el, 'clientHeight', 100);
  await wrapper.setProps({ rows: [...rows, landed()] });
  await flushPromises();
  expect(wrapper.find('.new-activity').exists()).toBe(false);
  expect(el.scrollTop).toBe(1000);
});

test('coming back down short of the end after the timeline lost room, the view stays put', async () => {
  const { wrapper, el, land } = await atTheEnd();
  fakeScroller.resize(el, 'clientHeight', 100);
  await fakeScroller.scrollTo(el, 0);
  await fakeScroller.scrollTo(el, 820);
  await land();
  expect(wrapper.find('.new-activity').text()).toBe('1 new');
  expect(el.scrollTop).toBe(820);
});

// A tool's detail opened in the last row is being read: that is growth, not lost room.
test('content opened at the end is not scrolled past when rows land', async () => {
  const { wrapper, el, land } = await atTheEnd();
  fakeScroller.resize(el, 'scrollHeight', 1100);
  await land();
  expect(wrapper.find('.new-activity').text()).toBe('1 new');
  expect(el.scrollTop).toBe(800);
});

// A clear landing while scrolled up takes the operator to it (ADR 0034): the parent's window
// opens at the marker, so the rows' top moves forward; that is a jump, not a "new" pill, and
// the hold lifts with it.
test('a clear landing while scrolled up jumps to the marker with no pill', async () => {
  const rows = trailing();
  const wrapper = mountTimeline(rows);
  const el = fakeScroller.pin(wrapper.find<HTMLElement>('.timeline').element);
  await fakeScroller.scrollTo(el, 0);
  await wrapper.setProps({ rows: [ev('session.cleared', {}), landed()] });
  await flushPromises();
  expect(wrapper.find('.new-activity').exists()).toBe(false);
  expect(wrapper.emitted('trim')).toBeUndefined();
  expect(el.scrollTop).toBe(1000);
  expect(wrapper.findAll('.item').length).toBeGreaterThan(0);
});

test('an open fold stays open, and the same element, across a trim and Show earlier', async () => {
  const rows = [...trailing(), landed(), ...call(true), ...call(true), landed()];
  const wrapper = mountTimeline(rows);
  const fold = wrapper.find<HTMLDetailsElement>('details.fold');
  fold.element.open = true;
  // A trim cuts the window's top rows; Show earlier brings them back.
  await wrapper.setProps({ rows: rows.slice(2) });
  expect(wrapper.find<HTMLDetailsElement>('details.fold').element).toBe(fold.element);
  await wrapper.setProps({ rows });
  expect(wrapper.find<HTMLDetailsElement>('details.fold').element).toBe(fold.element);
  expect(fold.element.open).toBe(true);
});

// A wake turn (ADR 0042 § 7) is one button over its rows: closed, only its replies and notify
// show under it; open, every row of the turn, in log order.
const at = (row: FluxEvent, seqAt: number): FluxEvent => ({ ...row, seq: seqAt });
const seqs = (wrapper: VueWrapper): string[] =>
  wrapper.findAll('.timeline > .item').map((item) => item.attributes('data-seq') ?? '');

test("a wake turn's row is a button that opens its rows in place", async () => {
  const rows = [
    at(ev('wake', { entries: ['e1', 'e2'], superseded: [] }), 901),
    at(ev('msg.user', { text: '[flux wake] 2 entries' }), 902),
    at(ev('msg.assistant', { text: 'Noted.' }), 903),
    at(ev('notify', { level: 'done', summary: 'all good' }), 904),
  ];
  const wrapper = mountTimeline(rows);
  const wake = { seq: 1000, from: 901, until: null, entries: 2, writes: [902] };
  await wrapper.setProps({ wakes: [wake] });
  const button = wrapper.get('button.woke');
  expect(button.text()).toBe('Woke for 2 reports');
  expect(button.attributes('aria-expanded')).toBe('false');
  expect(seqs(wrapper)).toEqual(['903', '904']);
  await button.trigger('click');
  expect(button.attributes('aria-expanded')).toBe('true');
  expect(seqs(wrapper)).toEqual(['901', '902', '903', '904']);
  await button.trigger('click');
  expect(seqs(wrapper)).toEqual(['903', '904']);
});

// A turn of text, tool, text, tool, text logs three `msg.assistant` rows (one per text block), and
// each renders, in order: drawn live, from a reloaded log, and under a wake turn's fold, with or
// without a notify. The spans come from the store's own fold over the log, as the screen's do.
const splitTurn = (): FluxEvent[] => [
  at(ev('wake', { entries: ['e1'], superseded: [] }), 921),
  at(ev('session.state', { state: 'running' }), 922),
  at(ev('turn.started', { provenance: ['wake'], writes: [924] }), 923),
  at(ev('msg.user', { text: '[flux wake] 1 entry' }), 924),
  at(ev('msg.assistant', { text: 'First.' }), 925),
  ...call(true).map((row, i) => at(row, 926 + i)),
  at(ev('msg.assistant', { text: 'Second.' }), 928),
  ...call(true).map((row, i) => at(row, 929 + i)),
  at(ev('msg.assistant', { text: 'Third.' }), 931),
  at(ev('notify', { level: 'done', summary: 'all good' }), 932),
];
// The chat's rows (the timeline never draws `turn.started`) and the store's spans, `upTo` a seq.
const chat = (upTo: number): { rows: FluxEvent[]; wakes: WakeTurn[] } => {
  const log = splitTurn().filter((event) => event.seq <= upTo);
  return {
    rows: log.filter((event) => event.type !== 'turn.started'),
    wakes: logFold.run(log, wakeTurns.fold).turns,
  };
};
const replies = (wrapper: VueWrapper): string[] =>
  wrapper
    .findAll('.timeline > .item')
    .filter((item) => item.classes().includes('assistant'))
    .map((item) => rowText(item));

test('every text block of a turn renders in order, live and reloaded', async () => {
  const reloaded = mountTimeline(chat(932).rows);
  expect(replies(reloaded)).toEqual(['First.', 'Second.', 'Third.']);
  // Live: the rows land a step at a time, each text block before the tool call after it.
  const live = mountTimeline(chat(925).rows);
  await live.setProps({ rows: chat(927).rows });
  await live.setProps({ rows: chat(930).rows });
  await live.setProps({ rows: chat(932).rows });
  expect(replies(live)).toEqual(['First.', 'Second.', 'Third.']);
});

test("a wake turn's replies show under its fold before and after its notify", async () => {
  const before = chat(931);
  const wrapper = mountTimeline(before.rows);
  await wrapper.setProps({ wakes: before.wakes });
  expect(wrapper.find('button.woke').exists()).toBe(true);
  expect(seqs(wrapper)).toEqual(['925', '928', '931']);
  expect(replies(wrapper)).toEqual(['First.', 'Second.', 'Third.']);
  await wrapper.setProps(chat(932));
  expect(seqs(wrapper)).toEqual(['925', '928', '931', '932']);
  expect(replies(wrapper)).toEqual(['First.', 'Second.', 'Third.']);
});

// The reported case: a Director's wake turn makes a tool call, then writes its reply as the turn's
// last text, and never reports. The reply shows below the fold's row.
test("a wake turn's final text after tool calls shows with no report", async () => {
  const log = [
    at(ev('wake', { entries: ['e1'], superseded: [] }), 941),
    at(ev('session.state', { state: 'running' }), 942),
    at(ev('turn.started', { provenance: ['wake'], writes: [944] }), 943),
    at(ev('msg.user', { text: '[flux wake] 1 entry' }), 944),
    ...[...call(true), ...call(true)].map((row, i) => at(row, 945 + i)),
    at(ev('msg.assistant', { text: 'Reply.' }), 949),
    at(ev('session.state', { state: 'idle' }), 950),
  ];
  const wrapper = mountTimeline(log.filter((event) => event.type !== 'turn.started'));
  await wrapper.setProps({ wakes: logFold.run(log, wakeTurns.fold).turns });
  expect(wrapper.find('button.woke').exists()).toBe(true);
  expect(seqs(wrapper)).toEqual(['949']);
  expect(wrapper.findAll('details.fold')).toHaveLength(0);
  expect(replies(wrapper)).toEqual(['Reply.']);
});
