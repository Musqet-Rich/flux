import { expect, test } from 'vitest';

import { refuseChanged } from './refuse-changed.ts';

const at = { file: '/file', data: '/data', otherService: undefined, repos: undefined };
const stands = { ...at, service: { file: '/file', state: { state: 'waiting' } } };
const runs = { ...at, service: { file: '/file', state: { state: 'running', pid: 7 } } };

// Then nobody was asked, so sessions could be at work in it.
test('a service that runs only since the first look is in the way', () => {
  expect(() => {
    refuseChanged(stands, runs);
  }).toThrow('the service runs by now, unlike when this began. Nothing was removed.');
});

test('one that ended or started anew is not', () => {
  const anew = { ...at, service: { file: '/file', state: { state: 'running', pid: 8 } } };
  refuseChanged(runs, stands);
  refuseChanged(runs, anew);
  expect(() => {
    refuseChanged(runs, { ...at, service: undefined });
  }).toThrow('this fluxd has no service any more');
});
