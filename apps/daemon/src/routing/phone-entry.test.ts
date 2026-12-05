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
