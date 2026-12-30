import { expect, test } from 'vitest';

import { box, made } from '../../test/hand-line.ts';
import { readEntries } from '../connection/read-entries.ts';
import type { Value } from '../connection/value-list.ts';
import { ansiOutput } from './ansi-output.ts';
import { terminalText } from './terminal-text.ts';
import type { TerminalRun } from './terminals.ts';

const run = (more: Partial<TerminalRun>): string =>
  terminalText.state({
    id: 'a',
    command: 'ls',
    folder: '~',
    state: 'over',
    output: ansiOutput.empty,
    isStopping: false,
    ...more,
  });

test.each([
  [{ code: 0, signal: null }, 'Done.'],
  [{ code: 3, signal: null }, 'Ended with exit code 3.'],
  [{ code: null, signal: 'SIGSEGV' }, 'Ended by SIGSEGV.'],
  [{ code: null, signal: null }, 'It could not be started.'],
  [
    { code: null, signal: 'SIGTERM', why: 'stopped' },
    'Ended by the box, as this app was away from it for a minute or more.',
  ],
  [{ code: null, signal: 'SIGTERM', why: 'late' }, 'Ended by the box, as it ran for 10 minutes.'],
  [
    { code: null, signal: 'SIGTERM', why: 'full' },
    'Ended by the box, as it said more than fits here.',
  ],
] as const)('an end of %o is told in words', (end, words) => {
  expect(run({ end })).toBe(words);
});

test('only what the operator has stopped is called stopped', () => {
  const end = { code: 130, signal: null, why: 'stopped' } as const;
  expect(run({ end, isStopping: true })).toBe('Stopped.');
});

test('what is not over says how it stands, and nothing while it goes well', () => {
  expect(run({ state: 'asked' })).toBe('Waiting for the box.');
  expect(run({ state: 'runs' })).toBe('');
  expect(run({ state: 'runs', isStopping: true })).toBe('Stopping.');
  expect(run({ state: 'unsure' })).toBe('Not sure this arrived.');
  expect(run({ state: 'refused', code: 'busy' })).toContain('Another command still runs here.');
  expect(run({ state: 'refused', code: 'odd' })).toBe('Not run. Something went wrong.');
});

const infoWith = (features: string[]): Value[] =>
  readEntries([
    made({ seq: 1, kind: 'box.info', body: { version: '3.0.0', features } }).replace(
      /"session":"[^"]*","term":1,/u,
      '',
    ),
  ]).map((one) => Object.assign(one, { box }) as Value);

const around = { boxes: [{ box, awake: true }], name: 'Harbour', isReady: true };
const values = infoWith(['terminal']);
const off = (why?: string, more: object = {}): string | undefined =>
  terminalText.off({ why }, box, { ...around, values, ...more });

test('nothing can be typed where it could not run, and it says why', () => {
  expect(off()).toBeUndefined();
  expect(off(undefined, { values: [] })).toBeUndefined();
  expect(off(undefined, { isReady: false })).toBe('No box can be reached now.');
  const asleep = 'Harbour is asleep or cannot be reached.';
  expect(off(undefined, { boxes: [{ box, awake: false }] })).toBe(asleep);
  expect(off('away')).toBe(asleep);
  const old = 'Harbour has an older Flux, without a terminal.';
  expect(off(undefined, { values: infoWith(['worktree']) })).toBe(old);
  expect(off('unsupported')).toBe(old);
  expect(off('no_folder')).toBe('The folder of this session is not there now.');
  expect(off('not_found')).toBe('Harbour does not know this session.');
});
