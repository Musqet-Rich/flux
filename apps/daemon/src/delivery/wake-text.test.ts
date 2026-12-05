import { expect, test } from 'vitest';

import type { InboxEntry } from '../routing/inbox-entry.ts';
import { wakeText } from './wake-text.ts';

// The wake text (ADR 0042 § 8, § 22 R2 and R3).

const entry = (over: Partial<InboxEntry>): InboxEntry => ({
  id: 'e1',
  manager: 'm',
  child: 'c1',
  kind: 'done',
  waking: true,
  text: 'status: ok / needs: none / next: wait',
  replySeq: null,
  askId: null,
  operator: null,
  also: [],
  idle: false,
  stale: false,
  idleWoke: false,
  batch: null,
  progress: null,
  operatorPushed: false,
  stuckExempt: false,
  state: 'in_flight',
  history: '',
  supersedes: [],
  wakeSeq: 1,
  failures: 0,
  arrivedAt: '',
  createdAt: '',
  updatedAt: '',
  ...over,
});

const one = (over: Partial<InboxEntry>, reply: string | null = null): string =>
  wakeText.render([{ entry: entry(over), title: 'Fix [flux] the\nlogin', reply }], 142_000);

test('a header, then one line per entry naming its id, child, title and kind', () => {
  expect(one({}).split('\n')).toEqual([
    '[flux wake] 1 entries; context 142000 tokens',
    '[flux] e1 c1 "Fix \\[flux] the login" done: status: ok / needs: none / next: wait',
  ]);
});

test('the line adds the history, the other recipients and the operator', () => {
  const line = one({ history: 'crashed 10:02', also: ['g2'], operator: 'ship it' });
  expect(line).toContain(
    'next: wait (was: crashed 10:02) (also sent to g2) (operator involved: "ship it")',
  );
});

test("an entry from a turn that left its child quiet says so after the report (§ 22's idle lane)", () => {
  expect(one({ idle: true, history: 'done 10:02' })).toContain(
    'next: wait (was: done 10:02) (idle, nothing queued)',
  );
});

test('the final reply follows as an indented block, flattened and escaped', () => {
  const text = one({}, 'Done.\n\nSee [flux wake] below');
  expect(text.split('\n')[2]).toBe('    Done. See \\[flux wake] below');
  expect(one({}, ' \n ').split('\n')).toHaveLength(2);
});

test('the reply is capped at 4,000 characters, saying how much was cut', () => {
  expect(wakeText.reply('a'.repeat(4500))).toBe(`${'a'.repeat(4000)}… (500 more characters)`);
  expect(wakeText.reply('a'.repeat(4000))).toBe('a'.repeat(4000));
  expect(wakeText.reply(`${'a'.repeat(3999)}😀b`)).toBe(`${'a'.repeat(3999)}… (3 more characters)`);
});

test.each([
  ['stopped', 'stopped without a report'],
  ['crashed', 'the agent process exited mid-turn'],
  ['restarted', 'the daemon restarted during its turn'],
  ['idle', 'idle, nothing queued'],
  ['context-high', 'context-high'],
])('every outcome renders: %s with no text says %j', (kind, words) => {
  expect(one({ kind, text: '' }).split('\n')[1]).toBe(
    `[flux] e1 c1 "Fix \\[flux] the login" ${kind}: ${words}`,
  );
});

test('an unknown context size says so', () => {
  expect(wakeText.render([], null)).toBe('[flux wake] 0 entries; context unknown');
});
