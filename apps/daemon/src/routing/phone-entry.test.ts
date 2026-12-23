import { expect, test } from 'vitest';

import { createSettingsStore } from '../create-settings-store.ts';
import { openDatabase } from '../open-database.ts';
import { inboxRow } from './inbox-row.ts';
import { phoneEntry } from './phone-entry.ts';

// An entry counts as pushed only when the toggle allows it and a push sink took it.

const entry = inboxRow({
  manager: 'm',
  id: 'e1',
  child: 'c',
  kind: 'ask',
  state: 'queued',
  waking: 1,
  text: 'q?',
  history: '',
  supersedes: '[]',
  failures: 0,
  arrived_at: '2026-12-04T10:00:00.000Z',
  created_at: '2026-12-04T10:00:00.000Z',
  updated_at: '2026-12-04T10:00:00.000Z',
});

test('with no push sink an allowed entry is not counted as pushed', () => {
  const settings = createSettingsStore({ db: openDatabase(':memory:'), reposDir: '/r' });
  expect([
    phoneEntry(settings, () => false)(entry),
    phoneEntry(settings, () => true)(entry),
  ]).toEqual([false, true]);
});

// An escalation is "needs you" (ADR 0060 § 1): a crash (§ 10: a flat crash pushes nothing) and a
// report go under notifyOnAsk; a late idle is progress, under notifyOnIdle.
test('an escalated crash or report pushes under notifyOnAsk, a late idle under notifyOnIdle', () => {
  const settings = createSettingsStore({ db: openDatabase(':memory:'), reposDir: '/r' });
  const crashed = { ...entry, kind: 'crashed', text: 'crashed' };
  const report = { ...entry, kind: 'report', text: 'status: x / needs: y / next: z' };
  const idle = { ...entry, kind: 'idle', text: '' };
  const types: string[] = [];
  const phone = phoneEntry(settings, (m) => types.push(m.type) > 0);
  settings.set({ notifyOnAsk: false, notifyOnIdle: true, notifyOnDone: true });
  const off = [phone(crashed), phone(report)];
  settings.set({ notifyOnAsk: true, notifyOnIdle: false });
  expect([off, phone(crashed), phone(report), phone(idle), types]).toEqual([
    [false, false],
    true,
    true,
    false,
    ['notify', 'notify'],
  ]);
});

test('an entry of several needs is cut to one entry’s length for the phone', () => {
  const settings = createSettingsStore({ db: openDatabase(':memory:'), reposDir: '/r' });
  const sent: string[] = [];
  const push = ({ summary }: { summary: string }): boolean => sent.push(summary) > 0;
  phoneEntry(settings, push)({ ...entry, kind: 'needs', text: 'n'.repeat(5000) });
  expect(sent.map((s) => s.length)).toEqual([600]);
});
