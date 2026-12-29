import { expect, test } from 'vitest';

import type { SettingSort } from './settings.ts';
import { settingValues } from './setting-values.ts';

const session = 'boxA-boxA_boxA-boxA_01-s1';

// From the tables in 4-session-life, 3.8 and 5-accounts, 2.
const cases: Record<SettingSort, { good: unknown[]; bad: unknown[] }> = {
  send: { good: ['steer', 'queue'], bad: ['later', true] },
  away: { good: ['ask-after-24h', 'carry-on', 'ask'], bad: ['24'] },
  'settle-after': { good: [1, 3, 'off'], bad: [0, 1.5, 'never'] },
  'compact-at': { good: [67_000, 200_000], bad: [66_999, '200000'] },
  'team-limit': { good: [1, 8], bad: [0] },
  'remove-merged-worktrees': { good: [true, false], bad: ['on'] },
  'keep-details': { good: [1, 90, 'forever'], bad: [0, 'off'] },
  notifications: {
    good: [
      {},
      { 'needs-you': false, idle: true, done: null, later: 1 },
      { quiet: { from: '22:00', to: '07:30', zone: 'Asia/Tokyo' }, 'muted-until': 5 },
    ],
    bad: [null, { idle: 'on' }, { quiet: { from: '24:00', to: '7:30', zone: 'UTC' } }],
  },
  theme: {
    good: [{ mode: 'dark' }, { colours: { light: { text: '#000' }, dark: {} } }],
    bad: [
      'dark',
      { mode: 'sepia' },
      { colours: { light: { text: 5 }, dark: {} } },
      { colours: { light: [], dark: {} } },
    ],
  },
  instructions: { good: ['Be brief', 'x'.repeat(65_536)], bad: ['', 'x'.repeat(65_537)] },
  director: { good: [session], bad: ['director'] },
  relays: { good: [[], ['https://relay.example.com']], bad: ['https://relay.example.com', [5]] },
  model: { good: ['large'], bad: [''] },
  effort: { good: ['high'], bad: [5] },
  price: { good: [{}, { input: 3, output: 0, cacheRead: null }], bad: [{ input: -1 }, 3] },
  required: { good: [true, false], bad: ['yes', 1] },
  name: { good: ['Desk', 'x'.repeat(300)], bad: ['', 'x'.repeat(301), 5] },
  current: { good: ['org-1 a@example.com api'], bad: [5] },
  next: { good: ['org-1 a@example.com api'], bad: [5] },
  'go-back': { good: [true, false], bad: ['on'] },
  'go-back-from-api': { good: [true, false], bad: ['on'] },
  'sign-in': {
    good: [
      { answer: 'use', name: 'ANTHROPIC_API_KEY', place: 'environment', from: 'environment' },
      {
        answer: 'picked',
        name: 'ANTHROPIC_API_KEY',
        place: 'environment',
        from: 'environment',
        address: null,
      },
      {
        answer: 'use',
        name: 'x',
        place: 'y',
        from: 'repo',
        address: { origin: 'https://gateway.example.com', hasPath: true, hash: 'A'.repeat(43) },
      },
    ],
    bad: [
      'use',
      { answer: 'ask', name: 'x', place: 'y', from: 'repo' },
      { answer: 'use', place: 'y', from: 'repo' },
      { answer: 'use', name: 'x', from: 'repo' },
      { answer: 'use', name: 'x', place: 'y' },
      {
        answer: 'use',
        name: 'x',
        place: 'y',
        from: 'repo',
        address: 'https://gateway.example.com',
      },
    ],
  },
};

test.each(Object.entries(cases))('%s', (sort, { good, bad }) => {
  const guard = settingValues[sort as SettingSort];
  expect(good.filter((value) => !guard(value))).toEqual([]);
  expect(bad.filter((value) => guard(value))).toEqual([]);
});
