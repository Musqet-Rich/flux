import type { EventPayloads, EventType, FluxEvent } from '@flux/protocol';
import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { rowText } from '../../test/row-text.ts';
import { describeEvent } from './describe-event.ts';
import EventItem from './EventItem.vue';

// ADR 0063 § 3, § 4, § 1.4: a report is a card with its kind, need, status and next step; an open
// is one info card; a push is a marked row saying whether it rang; quick replies leave a quiet
// note. Old `ask` and `notify` rows, from an older box, still render.

const ev = <T extends EventType>(type: T, payload: EventPayloads[T]): FluxEvent => ({
  seq: 1,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});

const report = { kind: 'progress', status: 'tests pass', needs: 'none', next: 'open the PR' };

test('a report is a card with its kind, need, status and next step', () => {
  expect(describeEvent(ev('report', report))).toEqual({
    kind: 'card',
    text: 'Report (Progress): tests pass',
    detail: undefined,
    tone: null,
    card: {
      title: 'Report',
      rich: true,
      badges: ['Progress'],
      body: 'tests pass',
      lines: [{ label: 'Next', text: 'open the PR' }],
    },
  });
  const asked = describeEvent(
    ev('report', { ...report, kind: 'question', needs: 'operator', next: '' }),
  );
  expect(asked.card).toMatchObject({ badges: ['Question', 'needs the operator'], lines: [] });
  expect(asked.tone).toBe('warn');
  expect(describeEvent(ev('report', { ...report, kind: 'blocked' })).tone).toBe('warn');
  expect(describeEvent(ev('report', { ...report, needs: 'manager' })).tone).toBe('warn');
  expect(describeEvent(ev('report', { ...report, kind: 'done' })).tone).toBe('ok');
  // A kind or a need a later box adds is shown as sent.
  const later = describeEvent(ev('report', { ...report, kind: 'paused', needs: 'later' }));
  expect(later.card?.badges).toEqual(['paused', 'needs the later']);
  // Only the names' own keys: a prototype key is shown as sent.
  const odd = describeEvent(ev('report', { ...report, kind: 'constructor' }));
  expect(odd.card?.badges).toEqual(['constructor']);
});

test('a report card renders its heading, marks, and its text as a reply does', () => {
  const status = 'tests pass\nPR #9 is open';
  const w = mount(EventItem, {
    props: { event: ev('report', { ...report, kind: 'blocked', needs: 'manager', status }) },
  });
  expect(w.find('.item').classes()).toEqual(expect.arrayContaining(['card', 'warn']));
  expect(w.find('.event-card .title').text()).toBe('Report');
  expect(w.findAll('.event-card .badge').map((b) => b.text())).toEqual([
    'Blocked',
    'needs the manager',
  ]);
  // The agent's words render as Markdown, as a reply's do (shared-links.ts links its paths).
  expect(w.find('.event-card .body.markdown').text()).toContain('PR #9 is open');
  expect(w.find('.event-card dt').text()).toBe('Next');
  expect(w.find('.event-card dd .markdown').text()).toBe('open the PR');
  const bold = mount(EventItem, {
    props: { event: ev('report', { ...report, status: '**green**', next: '`a.ts`' }) },
  });
  expect(bold.find('.event-card .body strong').text()).toBe('green');
  expect(bold.find('.event-card dd code').text()).toBe('a.ts');
});

const opened = { session: 's2', title: 'Fix login', repo: '/r', branch: 'fix', harness: 'claude' };

test('an open is one info card naming the role, title, branch and who opened it', () => {
  const byManager = describeEvent(ev('open', { ...opened, tier: 'lead', by: 's9' }));
  expect(byManager).toMatchObject({ kind: 'card', text: 'Opened Lead Fix login on fix' });
  expect(byManager.card).toEqual({
    title: 'Opened Lead',
    rich: false,
    badges: [],
    body: 'Fix login',
    session: 's2',
    lines: [
      { label: 'Branch', text: 'fix' },
      { label: 'Repo', text: '/r' },
      { label: 'Agent', text: 'claude' },
      { label: 'Opened by', text: 'manager', session: 's9' },
    ],
  });
  const byYou = describeEvent(ev('open', { ...opened, tier: 'builder' }));
  expect(byYou.card?.title).toBe('Opened Builder');
  expect(byYou.card?.lines.at(-1)).toEqual({ label: 'Opened by', text: 'you' });
  // On the parent's own log, an opener that is that session is this one.
  const bySelf = describeEvent(ev('open', { ...opened, tier: 'builder', by: 's1' }));
  expect(bySelf.card?.lines.at(-1)).toEqual({ label: 'Opened by', text: 'this session' });
  const branchy = mount(EventItem, {
    props: { event: ev('open', { ...opened, tier: 'lead', branch: 'a__b__c' }) },
  });
  expect(branchy.find('.event-card dd.plain').text()).toBe('a__b__c');
  expect(describeEvent(ev('open', { ...opened, tier: 'later' })).card?.title).toBe('Opened later');
  const w = mount(EventItem, { props: { event: ev('open', { ...opened, tier: 'lead' }) } });
  expect(w.findAll('.event-card')).toHaveLength(1);
  expect(w.find('.event-card .body').text()).toBe('Fix login');
});

// The mark sits between spaces, so runs of white space read as one.
const markText = (event: FluxEvent): { text: string; title: string | undefined; bells: number } => {
  const w = mount(EventItem, { props: { event } });
  return {
    text: rowText(w.find('.note')).replaceAll(/\s+/gu, ' '),
    title: w.find('.pushed').attributes('title'),
    bells: w.findAll('[data-icon="bell"]').length,
  };
};

test('a push is a marked row: pushed, held, or not pushed, each its own mark', () => {
  expect(markText(ev('push', { text: 'prod is down' }))).toEqual({
    text: 'Push: prod is down · pushed',
    title: 'Pushed to your phone',
    bells: 1,
  });
  const held = markText(ev('push', { text: 'night', held: true }));
  expect(held.text).toBe('Push: night · held');
  expect(held.title).toBe('Held for quiet hours or a mute; it rings when they end');
  const unsent = markText(ev('push', { text: 'again', notPushed: true }));
  expect(unsent.text).toBe('Push: again · not pushed');
  expect(unsent.title).toBe('Not rung: this session rang in the last 5 minutes, or pushes are off');
  const w = mount(EventItem, { props: { event: ev('push', { text: 'x', held: true }) } });
  expect(w.find('.pushed [data-icon="held"]').exists()).toBe(true);
  expect(w.find('.item').classes()).toContain('warn');
});

test('quick replies leave a quiet note of what was offered', () => {
  expect(describeEvent(ev('choices', { options: ['Yes', 'No'] }))).toEqual({
    kind: 'note',
    text: 'Quick replies offered: Yes · No',
    detail: undefined,
    tone: null,
  });
});

test('old ask and notify rows still render', () => {
  const ask = mount(EventItem, {
    props: {
      event: ev('ask', { askId: 'a1', question: 'Merge?', timeoutAt: '2026-01-01T01:00:00Z' }),
    },
  });
  expect(rowText(ask.find('.note'))).toBe('Asked: Merge?');
  const notify = mount(EventItem, {
    props: { event: ev('notify', { level: 'done', summary: 'shipped' }) },
  });
  expect(rowText(notify.find('.note'))).toBe('shipped');
});

test("a manager's message, a broadcast among them, names its sender; the operator's does not", () => {
  const sent = mount(EventItem, {
    props: { event: ev('msg.user', { text: 'Broadcast to 3: rebase', from: 'manager:m1' }) },
  });
  // With no session list provided, the sender is its short id (session-links-rows.test.ts).
  expect(sent.find('.sender').text()).toBe('From manager m1');
  expect(sent.find('.markdown').text()).toBe('Broadcast to 3: rebase');
  const own = mount(EventItem, {
    props: { event: ev('msg.user', { text: 'hi', from: 'operator' }) },
  });
  expect(own.find('.sender').exists()).toBe(false);
});
