import { toolDetails } from '@flux/protocol';
import { expect, test } from 'vitest';

import { PretendDetails } from './pretend-details.ts';

const call = { session: 's', turn: 't', id: 'a', name: 'Bash', title: 'npm test' };
const one = { id: 'a', name: 'Bash', title: 'npm test' };

const text = (details: PretendDetails, sort: 'tools' | 'text', id: string): string =>
  atob(details.piece({ sort, id, from: 0 })?.data ?? '');

test('the tools of a turn, and what each did, with the state it has by then', () => {
  const details = new PretendDetails();
  details.tool({ ...call, state: 'running' });
  details.tool({ ...call, id: 'b', state: 'running' });
  expect(text(details, 'text', 'a')).toBe('command: npm test');
  details.tool({ ...call, state: 'done' });
  details.tool({ ...call, id: 'b', state: 'failed' });
  expect(toolDetails.read(text(details, 'tools', 't'))).toEqual({
    ok: true,
    value: [
      { ...one, state: 'done' },
      { ...one, id: 'b', state: 'failed' },
    ],
  });
  expect(text(details, 'text', 'a')).toContain('npm test gave');
  expect(text(details, 'text', 'b')).toContain('stopped');
  expect(details.piece({ sort: 'text', id: 'a', from: 0 })).toMatchObject({ given: 17 });
});

test('nothing for another turn or tool', () => {
  const details = new PretendDetails();
  details.tool({ ...call, state: 'done' });
  expect(details.piece({ sort: 'tools', id: 'a', from: 0 })).toBeUndefined();
  expect(details.piece({ sort: 'text', id: 't', from: 0 })).toBeUndefined();
});

test('the same id in two turns is two tools, and without a turn the newest is meant', () => {
  const details = new PretendDetails();
  details.tool({ ...call, state: 'done' });
  details.tool({ ...call, turn: 'u', title: 'ls', state: 'done' });
  details.tool({ ...call, turn: 'v', id: 'b', state: 'done' });
  const given = (turn?: string): number | undefined =>
    details.piece({ sort: 'text', id: 'a', from: 0, turn })?.given;
  expect(given('t')).toBe('command: npm test'.length);
  expect(given('u')).toBe('command: ls'.length);
  expect(given()).toBe('command: ls'.length);
  expect(given('v')).toBeUndefined();
});
