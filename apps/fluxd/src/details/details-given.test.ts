import { join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

import { tempFolder } from '../../test/temp-folder.ts';
import { wholeDetail } from '../../test/whole-detail.ts';
import { Details } from './details.ts';

interface Opened {
  details: Details;
  // A call that is over, with what went in and what came out.
  ran: (id: string, input: unknown, output: string) => void;
}

const opened = async (): Promise<Opened> => {
  const details = new Details(join(await tempFolder(), 'details.db'), () => {});
  onTestFinished(() => {
    details.close();
  });
  const ran: Opened['ran'] = (id, input, output) => {
    details.started({ session: 's', turn: 't', id, name: 'Bash', title: id, input });
    details.ended({ session: 's', id, output, failed: false });
  };
  return { details, ran };
};

// The last part of a long text. All are as long, so nothing but the turn tells them apart.
const ends = (letter: string): object => ({
  data: Buffer.from(letter.repeat(12_187)).toString('base64url'),
  size: 262_187,
  given: 7,
});

test('each piece of a call says how much of the whole is what went in, and a list does not', async () => {
  const { details, ran } = await opened();
  ran('a', { command: 'echo €\n\n€' }, 'out\n\nof a');
  const given = Buffer.byteLength('command: echo €\n\n€');
  expect(details.piece('text', 'a', 0)).toMatchObject({ given });
  expect(details.piece('text', 'a', 5)).toMatchObject({ given });
  expect(details.piece('tools', 't', 0)).not.toHaveProperty('given');
});

test('the same id in two sessions or two turns is two calls, each found by its own turn', async () => {
  const { details } = await opened();
  const long = 300_000;
  for (const [session, turn, letter] of [
    ['mine', 't1', 'A'],
    ['mine', 't2', 'B'],
    ['other', 't3', 'C'],
  ] as const) {
    details.started({ session, turn, id: 'call_0', name: 'Bash', title: '', input: 'cat log' });
    details.ended({ session, id: 'call_0', output: letter.repeat(long), failed: false });
  }
  expect(details.piece('text', 'call_0', 250_000, 't1')).toEqual(ends('A'));
  expect(details.piece('text', 'call_0', 250_000, 't2')).toEqual(ends('B'));
  expect(details.piece('text', 'call_0', 250_000, 't3')).toEqual(ends('C'));
  // As an older app asks.
  expect(details.piece('text', 'call_0', 250_000)).toEqual(ends('C'));
  expect(details.piece('text', 'call_0', 0, 't4')).toBeUndefined();
});

test('also if that was cut, with the line that says so, and in the middle of no letter', async () => {
  const { details, ran } = await opened();
  ran('b', '€'.repeat(100_000), 'out');
  const said = '\n[Flux left out 37860 bytes here]\n';
  const half = '€'.repeat(43_690);
  const input = `${half}${said}${half}`;
  expect(wholeDetail(details, 'text', 'b')).toBe(`${input}\n\nout`);
  expect(details.piece('text', 'b', 0)?.given).toBe(Buffer.byteLength(input));
});
