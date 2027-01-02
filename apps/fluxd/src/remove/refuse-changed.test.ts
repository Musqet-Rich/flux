import { expect, test } from 'vitest';

import { refuseChanged } from './refuse-changed.ts';

const box = { asideBoxes: ['/data.aside-1'], boxes: new Set(['a', 'b']) };
const at = { box, file: '/file', data: '/data', otherService: undefined, repos: undefined };
const stands = { ...at, service: { file: '/file', state: { state: 'waiting' } } };
const runs = { ...at, service: { file: '/file', state: { state: 'running', pid: 7 } } };

// Then nobody was asked, so sessions could be at work in it.
test('a service that runs only since the first look is in the way', () => {
  expect(() => {
    refuseChanged(stands, runs, false);
  }).toThrow('the service runs by now, unlike when this began. Nothing was removed.');
});

test('one that ended or started anew is not', () => {
  const anew = { ...at, service: { file: '/file', state: { state: 'running', pid: 8 } } };
  refuseChanged(runs, stands, false);
  refuseChanged(runs, anew, false);
  expect(() => {
    refuseChanged(runs, { ...at, service: undefined }, false);
  }).toThrow('this fluxd has no service any more');
});

test('with the data, a box that came or went since is in the way', () => {
  const same = { ...at, box: { ...box, boxes: new Set(['b', 'a']) }, service: undefined };
  const other = { ...same, box: { ...box, boxes: new Set(['a', 'c']) } };
  const more = { ...same, box: { ...box, asideBoxes: [] } };
  refuseChanged(same, same, true);
  refuseChanged(same, other, false);
  for (const now of [other, more]) {
    expect(() => {
      refuseChanged(same, now, true);
    }).toThrow('the boxes in /data and beside it are others by now');
  }
});
