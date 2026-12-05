import { expect, test } from 'vitest';

import { holdRig } from '../../test/hold-rig.ts';

// When a send's operator hold lapses (ADR 0042 § 5, hold-turns.ts): 2 minutes after the turn that
// took the operator's write ends. A write sent while a turn runs rides on it, and the settle window
// (35 seconds) starts only when that turn ends; a write no turn has taken by then lapses from it.
// A nudge sequence's held write waits for its batch. Tree: fm > g > c, c2.

const { minute } = holdRig;
const active = 'operator_active';
const ended = 'operator hold ended: the operator is done with it; you may act on it again';

test('a write sent mid-turn rides on it, then runs as its own turn; the hold lapses after that', () => {
  const r = holdRig.create();
  r.emit('c', 'turn.started', { provenance: ['manager:g'] });
  r.send('c', 'leave the tests alone');
  r.advance(10 * minute);
  r.emit('c', 'turn.ended', {});
  r.advance(30_000);
  r.emit('c', 'turn.started', { provenance: ['operator'] });
  r.advance(10 * minute);
  r.turn('c', ['self']);
  expect(r.holds.kind('c')).toBe('send');
  r.emit('c', 'turn.ended', {});
  r.advance(2 * minute - 1);
  expect([r.holds.held('c'), r.refused('g', 'c')]).toEqual([true, expect.stringContaining(active)]);
  r.advance(1);
  expect([r.holds.held('c'), r.refused('g', 'c')]).toEqual([false, null]);
  expect(r.ended).toEqual([
    {
      session: 'c',
      notes: [
        {
          manager: 'g',
          kind: 'note',
          waking: true,
          text: ended,
          operator: 'leave the tests alone',
        },
      ],
    },
  ]);
});

test("a later write folded into the operator's own turn keeps the hold until that turn ends", () => {
  const r = holdRig.create();
  r.send('c', 'do X');
  r.emit('c', 'turn.started', { provenance: ['operator'] });
  r.advance(3 * minute);
  r.send('c', 'also Y');
  r.advance(7 * minute);
  expect(r.holds.held('c')).toBe(true);
  r.emit('c', 'turn.ended', {});
  r.advance(35_000 + 2 * minute - 1);
  expect(r.holds.held('c')).toBe(true);
  r.advance(1);
  expect(r.holds.held('c')).toBe(false);
});

test('a write no turn takes (a slash command) lapses 2 minutes after the settle window', () => {
  const r = holdRig.create();
  r.send('c', '/model');
  r.advance(35_000 + 2 * minute - 1);
  expect(r.holds.held('c')).toBe(true);
  r.advance(1);
  expect(r.holds.held('c')).toBe(false);
});

test('a later send restarts the clock; a process that exits ends the turn', () => {
  const r = holdRig.create();
  r.send('c', 'one');
  r.turn('c', ['operator']);
  r.advance(minute);
  r.send('c', 'two');
  r.emit('c', 'turn.started', { provenance: ['operator'] });
  r.advance(5 * minute);
  r.emit('c', 'session.state', { state: 'idle' });
  expect(r.holds.held('c')).toBe(true);
  r.emit('c', 'session.state', { state: 'ended' });
  r.advance(2 * minute);
  expect(r.ended.map((e) => e.notes)).toEqual([[]]);
});

test('a write a nudge sequence holds waits for its batch, however long the sequence runs', () => {
  const r = holdRig.create();
  r.send('c', 'after you compact', { on: true });
  r.turn('c', ['self']);
  r.advance(10 * minute);
  r.turn('c', ['self']);
  expect(r.holds.held('c')).toBe(true);
  r.turn('c', ['operator']);
  r.advance(2 * minute);
  expect(r.ended.map((e) => e.session)).toEqual(['c']);
});

test('a write the nudge sequence catches only at the end of the turn it rode on waits too', () => {
  const r = holdRig.create();
  const deferred = { on: false };
  r.emit('c', 'turn.started', { provenance: ['manager:g'] });
  r.send('c', 'when you are done', deferred);
  r.emit('c', 'turn.ended', {});
  deferred.on = true;
  r.turn('c', ['self']);
  r.advance(10 * minute);
  expect(r.holds.held('c')).toBe(true);
  r.turn('c', ['operator']);
  r.advance(2 * minute);
  expect(r.holds.held('c')).toBe(false);
});

test('a write sent during a {self} compaction rides on it; the turn after takes it', () => {
  const r = holdRig.create();
  r.emit('c', 'turn.started', { provenance: ['self'] });
  r.advance(5000);
  r.send('c', 'when you are back');
  r.advance(85_000);
  r.emit('c', 'turn.ended', {});
  r.emit('c', 'turn.started', { provenance: ['operator'] });
  r.advance(5 * minute);
  expect(r.holds.held('c')).toBe(true);
  r.emit('c', 'turn.ended', {});
  r.advance(2 * minute);
  expect(r.holds.held('c')).toBe(false);
});

test('a turn takes the write it lists; a harness turn with no sender takes none', () => {
  const r = holdRig.create();
  r.send('c', 'one');
  r.advance(10_000);
  r.turn('c', []);
  r.advance(25_000 + 2 * minute - 1);
  expect(r.holds.held('c')).toBe(true);
  r.advance(1);
  const listed = holdRig.create();
  const two = listed.send('c', 'two');
  listed.emit('c', 'turn.started', { provenance: ['operator'], writes: [two] });
  listed.advance(10 * minute);
  expect([r.holds.held('c'), listed.holds.held('c')]).toEqual([false, true]);
});

test('a held write whose batch starts no turn is looked at again, and lapses once released', () => {
  const r = holdRig.create();
  const deferred = { on: true };
  r.send('c', '/model', deferred);
  r.advance(10 * minute);
  expect(r.holds.held('c')).toBe(true);
  deferred.on = false;
  r.advance(35_000 + 2 * minute);
  expect(r.holds.held('c')).toBe(false);
});

test("a send after an interrupt waits past the interrupted process's exit for its own turn", () => {
  const r = holdRig.create();
  r.emit('c', 'turn.started', { provenance: ['manager:g'] });
  r.holds.interrupted('c');
  const seq = r.send('c', 'do it my way');
  r.emit('c', 'session.state', { state: 'ended' });
  r.advance(10_000);
  r.emit('c', 'turn.started', { provenance: ['operator'], writes: [seq] });
  r.advance(5 * minute);
  expect(r.holds.kind('c')).toBe('send');
  r.emit('c', 'turn.ended', {});
  r.advance(2 * minute);
  expect(r.holds.held('c')).toBe(false);
});

test("after the exit, a turn that lists no writes takes the operator's write it follows", () => {
  const r = holdRig.create();
  r.emit('c', 'turn.started', { provenance: ['manager:g'] });
  r.holds.interrupted('c');
  r.send('c', 'do it my way');
  r.emit('c', 'session.state', { state: 'ended' });
  r.advance(10_000);
  r.emit('c', 'turn.started', { provenance: ['operator'] });
  r.advance(5 * minute);
  expect(r.holds.kind('c')).toBe('send');
  r.emit('c', 'turn.ended', {});
  r.advance(2 * minute);
  expect(r.holds.held('c')).toBe(false);
});

test('a process exiting while the settle window runs does not start it again', () => {
  const r = holdRig.create();
  r.send('c', '/model');
  r.advance(20_000);
  r.emit('c', 'session.state', { state: 'ended' });
  r.advance(15_000 + 2 * minute - 1);
  expect(r.holds.held('c')).toBe(true);
  r.advance(1);
  expect(r.holds.held('c')).toBe(false);
});
