import type { EventPayloads, EventType, FluxEvent } from '@flux/protocol';
import { expect, test } from 'vitest';

import { describeEvent } from './describe-event.ts';

const ev = <T extends EventType>(type: T, payload: EventPayloads[T]): FluxEvent => ({
  seq: 1,
  ts: '2026-01-01T00:00:00Z',
  session: 's1',
  type,
  payload,
});

const text = (event: FluxEvent): string => describeEvent(event).text;

test('a routed outcome names its manager, and says when it waits as digest', () => {
  expect(text(ev('routed', { target: 'm1', entryId: 'e1', kind: 'done', waking: true }))).toBe(
    'Routed done to manager session m1',
  );
  expect(text(ev('routed', { target: 'm1', entryId: 'e1', kind: 'info', waking: false }))).toBe(
    'Routed info to manager session m1 (digest)',
  );
});

test('a wake counts its reports and what they superseded', () => {
  expect(text(ev('wake', { entries: ['e1'], superseded: [] }))).toBe('Woke for 1 report');
  expect(text(ev('wake', { entries: ['e1', 'e2'], superseded: ['e0'] }))).toBe(
    'Woke for 2 reports, 1 superseded',
  );
});

test('an escalation is a warning in words, an unknown reason as written', () => {
  expect(describeEvent(ev('escalated', { reason: 'parent_down', entryId: 'e1' }))).toEqual({
    kind: 'note',
    text: 'Escalated to you: parent down',
    detail: undefined,
    tone: 'warn',
  });
  expect(text(ev('escalated', { reason: 'later' }))).toBe('Escalated to you: later');
});

test('an open names the tier, the title and the branch; an unknown tier as sent', () => {
  const opened = {
    session: 's2',
    title: 'Fix login',
    repo: '/r',
    branch: 'fix',
    harness: 'claude',
  };
  expect(text(ev('open', { ...opened, tier: 'lead', by: 's1' }))).toBe(
    'Opened Lead Fix login on fix',
  );
  expect(text(ev('open', { ...opened, tier: 'builder' }))).toBe('Opened Builder Fix login on fix');
  expect(text(ev('open', { ...opened, tier: 'later' }))).toBe('Opened later Fix login on fix');
});

// ADR 0063 § 4: a managed session's report, as a note until its card lands; a need or a stop warns.
test('a report reads its kind, status, need and next step', () => {
  const report = {
    kind: 'progress',
    status: 'tests pass',
    needs: 'none',
    next: 'open the PR',
  } as const;
  expect(describeEvent(ev('report', report))).toEqual({
    kind: 'note',
    text: 'Report (progress): tests pass · next: open the PR',
    detail: undefined,
    tone: null,
  });
  const asked = { ...report, kind: 'question', needs: 'operator', next: '' } as const;
  expect(describeEvent(ev('report', asked))).toEqual({
    kind: 'note',
    text: 'Report (question, needs the operator): tests pass',
    detail: undefined,
    tone: 'warn',
  });
  expect(describeEvent(ev('report', { ...report, kind: 'blocked' })).tone).toBe('warn');
  expect(describeEvent(ev('report', { ...report, needs: 'manager' })).tone).toBe('warn');
});

// ADR 0063 § 3: a top-level session's quick replies and push, as notes until their cards land.
test('choices list their options; a push warns and says whether it rang', () => {
  expect(describeEvent(ev('choices', { options: ['Yes', 'No'] }))).toEqual({
    kind: 'note',
    text: 'Quick replies: Yes · No',
    detail: undefined,
    tone: null,
  });
  expect(describeEvent(ev('push', { text: 'prod is down' }))).toEqual({
    kind: 'note',
    text: 'Pushed to your phone: prod is down',
    detail: undefined,
    tone: 'warn',
    pushed: true,
  });
  expect(describeEvent(ev('push', { text: 'night', held: true }))).toMatchObject({
    text: 'Push held for quiet hours: night',
    pushed: true,
  });
  expect(describeEvent(ev('push', { text: 'again', notPushed: true }))).toMatchObject({
    text: 'Push not sent (feed only): again',
    pushed: false,
  });
});
