import type { BoxUpdate } from '@flux/protocol';
import { expect, test } from 'vitest';

import type { CommandState, ListedCommand } from '../connection/commander.ts';
import type { UpdateNow } from './update-text.ts';
import { updateText } from './update-text.ts';

const minute = 60_000;
const day = 1440 * minute;
const now = 100 * day;
const nothing: BoxUpdate | undefined = undefined;

const view = (update?: BoxUpdate, more: Partial<UpdateNow> = {}): UpdateNow => ({
  update,
  time: now - minute,
  running: '3.0.0',
  isAwake: true,
  asked: undefined,
  now,
  ...more,
});
const asked = (state: CommandState): ListedCommand => ({
  id: 'c',
  name: 'box.update',
  to: 'b',
  args: {},
  made: now,
  ends: now + day,
  state,
});
const { stateText, adviceText, askedText, backText, checkedText, offered, isStale } = updateText;

test.each<[BoxUpdate, string]>([
  [{ state: 'looking' }, 'looks for a newer version'],
  [{ state: 'loading', version: '3.1.0' }, 'Version 3.1.0 is being downloaded'],
  [{ state: 'loading' }, 'The new version is being downloaded'],
  [
    { state: 'waiting', version: '3.1.0', until: now + 9.5 * minute },
    'Version 3.1.0 is ready. It waits for what runs, and no new turn begins. It goes ahead by itself in 10 minutes at the latest.',
  ],
  [{ state: 'waiting', until: now - minute }, 'in a minute at the latest'],
  [{ state: 'restarting', version: '3.1.0' }, 'changes to version 3.1.0'],
  [
    { state: 'taken_back', version: '3.1.0' },
    'It ran version 3.1.0, and somebody took it back, 1m ago.',
  ],
  [{ state: 'taken_back' }, 'It ran a later version, and somebody took it back'],
  [{ state: 'placed', version: '3.1.0' }, 'runs once somebody starts fluxd again'],
  [{ state: 'newest' }, 'There is nothing newer.'],
  [{ state: 'found', version: '3.1.0' }, 'Version 3.1.0 is there.'],
  // It was updated at its terminal since.
  [{ state: 'found', version: '3.0.0' }, 'There is nothing newer.'],
  [{ state: 'failed' }, 'goes on with the version it had'],
])('each state has its words: %j', (update, words) => {
  expect(stateText(view(update))).toContain(words);
});

test('only a version that runs there is said to be in force', () => {
  const update: BoxUpdate = { state: 'updated', version: '3.1.0' };
  expect(stateText(view(update, { running: '3.1.0' }))).toBe('Version 3.1.0 is in force, 1m ago.');
  expect(stateText(view(update, { running: undefined }))).toContain('3.1.0 is in force');
  expect(stateText(view(update, { running: '3.0.0' }))).toBe(
    'It went on to version 3.1.0, and runs version 3.0.0 now.',
  );
});

test('of one that it was taken back from it says that, and not that it is new', () => {
  const takenBack = true;
  const found: BoxUpdate = { state: 'found', version: '3.1.0', takenBack };
  expect(stateText(view(found))).toBe(
    'This box was taken back from version 3.1.0. It goes there again only if you ask for it.',
  );
  // It says it once.
  expect(backText(view(found))).toBeUndefined();
  expect(offered({ update: found, running: '3.0.0' })).toBe('3.1.0');
  const said = 'This box was taken back from that version before.';
  const others: BoxUpdate['state'][] = ['loading', 'waiting', 'restarting', 'placed', 'failed'];
  expect(others.map((state) => backText(view({ ...found, state })))).toEqual(
    others.map(() => said),
  );
  expect(backText(view({ ...found, takenBack: null, state: 'loading' }))).toBeUndefined();
  // It runs there again.
  expect(backText(view({ ...found, state: 'failed' }, { running: '3.1.0' }))).toBeUndefined();
});

test('why it failed is said in the words of the box, and in no others', () => {
  const why = 'The <b>disk</b> is full. See https://example.com.';
  expect(stateText(view({ state: 'failed', why }))).toBe(why);
  // It would be read from the other end.
  expect(stateText(view({ state: 'failed', why: 'It is \u202Efull.' }))).toBe('It is full.');
});

test('only what is newer than what runs is offered, and nothing while something is under way', () => {
  const of = (update: BoxUpdate, running: string | undefined = '3.0.0'): string | undefined =>
    offered({ update, running });
  expect(of({ state: 'found', version: '3.1.0' })).toBe('3.1.0');
  expect(of({ state: 'failed', version: '3.1.0' })).toBe('3.1.0');
  expect(of({ state: 'found', version: '3.1.0' }, '3.1.0')).toBeUndefined();
  expect(of({ state: 'loading', version: '3.1.0' })).toBeUndefined();
  expect(of({ state: 'placed', version: '3.1.0' })).toBeUndefined();
  expect(of({ state: 'failed' })).toBeUndefined();
  expect(offered({ update: { state: 'found', version: '3.1.0' }, running: undefined })).toBe(
    '3.1.0',
  );
});

test('a look that fails is left at that for a day, and then there is something to do', () => {
  const failed: BoxUpdate = { state: 'failed', why: 'Try again later.', checkedAt: now - minute };
  expect(adviceText(view(failed))).toBeUndefined();
  const old = adviceText(view({ ...failed, checkedAt: now - 3 * day }));
  expect(old).toContain('It last heard which versions there are 3d ago.');
  expect(old).toContain('github.com');
  expect(old).toContain('install Flux anew there');
  expect(adviceText(view({ ...failed, checkedAt: null }))).toContain('has never heard');
});

test('one that cannot go on to a version it found says at once what to do if that stays so', () => {
  const failed: BoxUpdate = { state: 'failed', version: '3.1.0', why: 'No.', checkedAt: now };
  const advice = 'If it fails again in a day, install Flux anew there';
  expect(adviceText(view(failed))).toContain(advice);
  expect(adviceText(view({ ...failed, checkedAt: now - 9 * day }))).toContain(advice);
  // It was updated at its terminal since.
  expect(adviceText(view(failed, { running: '3.1.0' }))).toBeUndefined();
});

test('something newer that this version cannot trust has its own words', () => {
  const advice = adviceText(view({ state: 'newest', checkedAt: now, passedOver: true }));
  expect(advice).toContain('newer still was left out');
  expect(advice).toContain('no release of Flux');
  expect(advice).toContain('install Flux anew there');
});

test('a look that found only what it cannot trust says at once what to do', () => {
  const why = 'What calls itself newer is not signed as a release is, so it was not taken.';
  const failed: BoxUpdate = { state: 'failed', why, checkedAt: now, passedOver: true };
  expect(stateText(view(failed))).toBe(why);
  const advice = adviceText(view(failed));
  // The box has said already that it was left out.
  expect(advice).toMatch(/^Either it is no release of Flux/u);
  expect(advice).toContain('install Flux anew there');
  expect(advice).not.toContain('github.com');
  expect(offered({ update: failed, running: '3.0.0' })).toBeUndefined();
  // Here `why` is of the older one that it did find.
  const other = adviceText(view({ ...failed, version: '3.1.0' }));
  expect(other).toContain('newer still was left out');
});

test('one that is away in the middle of it is as it was last heard of', () => {
  const isAwake = false;
  const loading: BoxUpdate = { state: 'loading' };
  expect(adviceText(view(loading))).toBeUndefined();
  expect(adviceText(view(loading, { isAwake }))).toContain('Last heard of it 1m ago');
  const restarting: BoxUpdate = { state: 'restarting' };
  expect(adviceText(view(restarting, { isAwake }))).not.toContain('fluxd service status');
  const time = now - 3 * minute;
  expect(adviceText(view(restarting, { isAwake, time }))).toContain('fluxd service status');
});

test('what was asked from here is said until the box says it itself', () => {
  const said = (state: CommandState, isAwake = true): string | undefined =>
    askedText(view(nothing, { asked: asked(state), isAwake }));
  expect(askedText(view())).toBeUndefined();
  expect(said({ state: 'sending' })).toContain('as soon as one of your boxes can be reached');
  expect(said({ state: 'accepted' }, false)).toBe('It begins once this box is awake.');
  expect(said({ state: 'accepted' })).toBe('It was asked.');
  expect(said({ state: 'started' })).toBeUndefined();
  expect(said({ state: 'refused', code: 'not_allowed' })).toContain('does not let you');
  expect(said({ state: 'refused', code: 'expired' })).toContain('its box was away for too long');
  expect(said({ state: 'no_answer' })).toContain('no answer in time');
  expect(said({ state: 'refused', code: 'under_way' })).toBeUndefined();
  expect(said({ state: 'failed', code: 'not_updated' })).toBeUndefined();
  expect(said({ state: 'refused', code: 'unsupported' })).toBeUndefined();
});

test('when it last looked, and whether that is long ago', () => {
  expect(checkedText(view())).toContain('has not heard yet');
  expect(checkedText(view({ state: 'newest', checkedAt: now - 120 * minute }))).toBe(
    'Last looked 2h ago.',
  );
  expect(isStale(view())).toBe(true);
  expect(isStale(view({ state: 'newest', checkedAt: now - 2 * day }, { time: 0 }))).toBe(true);
  // It has tried since.
  expect(isStale(view({ state: 'failed', checkedAt: now - 2 * day }))).toBe(false);
});
