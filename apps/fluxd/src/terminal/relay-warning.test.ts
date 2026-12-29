import { expect, test } from 'vitest';

import { relayWarning } from './relay-warning.ts';

const old = 'https://old.example.com';
const to = 'https://new.example.com';
const unset = { address: 'https://rc.fluxagent.me', name: 'the one of Flux' } as const;

test('before it is set, what becomes of the apps, and the way back', () => {
  expect(relayWarning({ old, to, unset })).toBe(
    `Every app that is paired now stays at the old relay. It reaches no box any more, until it is paired again or the old relay is set again.
All boxes go to the new one. If no relay is there, no app reaches any of them, and nothing goes back by itself.
The way back is \`fluxd relay set ${old}\` at each box. A limited box cannot do that.`,
  );
});

test('before it is cleared, where each box goes, and this one', () => {
  expect(relayWarning({ old, to: null, unset })).toBe(
    `Every app that is paired now stays at the old relay. It reaches no box any more, until it is paired again or the old relay is set again.
Each box goes to its own FLUXD_RELAY, or without that to the one of Flux. This box goes to the one of Flux, https://rc.fluxagent.me.
The way back is \`fluxd relay set ${old}\` at each box. A limited box cannot do that.`,
  );
});

test.each([
  [old, unset],
  [null, { address: old, name: 'its FLUXD_RELAY' } as const],
])('a box that does not move by it is not said to lose its apps', (next, own) => {
  const warning = relayWarning({ old, to: next, unset: own });
  expect(warning).toContain('This box stays where it is.');
  expect(warning).not.toContain('Every app');
  expect(warning).not.toContain('The way back');
});

test.each(['http://localhost:1', 'http://127.0.0.1:8797', 'http://[::1]', 'https://localhost'])(
  '%s is another place for each box',
  (address) => {
    expect(relayWarning({ old, to: address, unset })).toContain(
      'This address is on this machine. Every other box would look for a relay on its own.',
    );
  },
);

test('an address that only begins like this machine is not taken for it', () => {
  const like = 'https://localhost.example.com';
  expect(relayWarning({ old, to: like, unset })).not.toContain('on this machine');
});
