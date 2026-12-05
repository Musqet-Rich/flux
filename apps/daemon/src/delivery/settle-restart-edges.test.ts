import { expect, test } from 'vitest';

import { deliveryHarness } from '../../test/delivery-harness.ts';
import { restartRig } from '../../test/restart-rig.ts';
import { adoptedNote } from '../tree/adopted-note.ts';
import { updateTexts } from '../update/update-texts.ts';
import { restartPause } from './restart-pause.ts';

// The edges of a start's routing work (ADR 0042 § 12): routing off, the toggles, a general, the
// chain gate closed, a pause left from the last start, no `chain` manager, and a turn with no
// routed work. Tree as the delivery harness: `m` > `c`.

const { settle, midWake, heldPush, paused, kinds } = restartRig;

const waits = '1 waking entry waits until you send to a manager.';

test('with routing off, nobody is told, but the push still names the managers', () => {
  const h = midWake();
  h.routing.on = false;
  const run = settle(h, { interrupted: ['c'] });
  expect(h.entries().filter((e) => e.kind === 'restarted')).toEqual([]);
  expect(run.pushes.map((p) => p.summary)).toEqual([`Flux restarted. Interrupted: m. ${waits}`]);
});

test('with every notify toggle off, nothing is pushed', () => {
  const h = midWake();
  h.flux.notifyOnAsk = false;
  h.flux.notifyOnIdle = false;
  h.flux.notifyOnDone = false;
  expect(settle(h, { interrupted: ['c'] }).pushes).toEqual([]);
});

test('an interrupted general leaves its manager only a digest note', () => {
  const h = deliveryHarness();
  h.sessions.create({
    session: 'g',
    title: 'General',
    repo: '/r',
    worktree: '/w/g',
    branch: 'b',
    base: 'HEAD',
    harness: 'claude',
    parent: 'm',
    manager: true,
    chain: true,
  });
  settle(h, { selfUpdate: true, interrupted: ['g'] });
  expect(h.entries().map((e) => [e.child, e.kind, e.waking, e.text])).toEqual([
    ['g', 'note', false, 'restarted; resuming its own captains'],
  ]);
});

test('with the chain gate closed, only the held-write push goes', () => {
  const h = deliveryHarness(false);
  h.add({ id: 'e1' });
  const run = settle(h, { interrupted: ['c'], held: [heldPush] });
  expect(run.pushes).toEqual([heldPush]);
  expect(kinds(h)).toEqual([['e1', 'done', true, 'queued']]);
  expect(paused(h)).toBe(false);
});

test('a self-update never lifts a pause an earlier start set; only looks', () => {
  const h = midWake();
  restartPause(h.db).pause(new Date(h.now()));
  const run = settle(h, { selfUpdate: true });
  expect(paused(h)).toBe(true);
  expect(h.treeChanges.count).toBe(0);
  h.advance(5000);
  expect(h.sent).toEqual([]);
  expect(run.pushes).toEqual([]);
});

test('the pause survives a second restart, which pushes again only with news', () => {
  const h = midWake();
  expect(settle(h, {}).pushes).toHaveLength(1);
  const again = h.restart();
  expect(paused(again)).toBe(true);
  expect(settle(again, {}).pushes).toEqual([]);
  expect(settle(again, { held: [heldPush] }).pushes).toHaveLength(1);
  expect(paused(again)).toBe(true);
});

test('with no chain manager there is no pause, and one left behind is cleared', () => {
  const h = deliveryHarness();
  h.sessions.clearChain('m');
  restartPause(h.db).pause(new Date(h.now()));
  expect(settle(h, {}).pushes).toEqual([]);
  expect(paused(h)).toBe(false);
});

test('a turn with no routed work (operator-only or self) tells nobody', () => {
  const h = midWake();
  h.append('c', 'turn.started', { provenance: ['operator'] });
  const run = settle(h, { interrupted: ['c'] });
  expect(h.entries().filter((e) => e.kind === 'restarted')).toEqual([]);
  expect(run.pushes.map((p) => p.summary)).toEqual([`Flux restarted. ${waits}`]);
});

test('a turn with no turn.started counts as routed work', () => {
  const h = midWake();
  settle(h, { selfUpdate: true, interrupted: ['c'] });
  expect(kinds(h).at(-1)).toEqual(['r1', 'restarted', true, 'queued']);
});

test('a send logged after the last turn.started counts as routed work, whoever ran that turn', () => {
  const h = midWake();
  h.append('c', 'turn.started', { provenance: ['operator'] });
  h.append('c', 'msg.user', { text: 'go on' });
  settle(h, { selfUpdate: true, interrupted: ['c'] });
  expect(kinds(h).at(-1)).toEqual(['r1', 'restarted', true, 'queued']);
});

// ADR 0048: the box's update warning, folded into an operator's turn, is the box's own `self`
// row, not a send that would make the turn routed; a real send after it still is.
test('an update warning folded into an operator turn does not make it routed', () => {
  const h = midWake();
  h.append('c', 'turn.started', { provenance: ['operator'] });
  const warning = updateTexts.warning('1.5.0', '1.6.0', 60_000);
  h.append('c', 'msg.user', { text: warning });
  const run = settle(h, { selfUpdate: true, interrupted: ['c'] });
  expect(h.entries().filter((e) => e.kind === 'restarted')).toEqual([]);
  expect(run.restarted).toEqual([]);
  const after = midWake();
  after.append('c', 'turn.started', { provenance: ['operator'] });
  after.append('c', 'msg.user', { text: warning });
  after.append('c', 'msg.user', { text: 'go on' });
  expect(settle(after, { selfUpdate: true, interrupted: ['c'] }).restarted).toEqual(['c']);
});

// #226: the box's adoption note, folded into an operator's turn, is `self` too.
test('an adoption note folded into an operator turn does not make it routed', () => {
  const h = midWake();
  h.append('c', 'turn.started', { provenance: ['operator'] });
  h.append('c', 'msg.user', { text: adoptedNote.text('You report to manager session m.') });
  expect(settle(h, { selfUpdate: true, interrupted: ['c'] }).restarted).toEqual([]);
});

test('a self-update with no chain manager left clears a pause left behind', () => {
  const h = deliveryHarness();
  h.sessions.clearChain('m');
  restartPause(h.db).pause(new Date(h.now()));
  settle(h, { selfUpdate: true });
  expect(paused(h)).toBe(false);
});

test('with the chain gate closed a start prunes nothing and an exit touches no wake', () => {
  const h = deliveryHarness(false);
  h.add({ id: 'e1' });
  h.db.exec("UPDATE inbox SET state = 'delivered', updated_at = '2020-01-01T00:00:00.000Z'");
  settle(h, { interrupted: ['c'] });
  h.delivery.exited('m', false);
  expect(kinds(h)).toEqual([['e1', 'done', true, 'delivered']]);
});

test('a fault in one routing step skips no other, and the pause and push still follow', () => {
  const h = midWake();
  const broken = {
    ...h.inbox,
    prune: (): number => {
      throw new RangeError('database is locked');
    },
  };
  const run = settle({ ...h, inbox: broken }, { interrupted: ['c'] });
  // The prune's fault skips nothing after it: the wake in flight is still sent back.
  expect(h.states()['e1']).not.toBe('in_flight');
  expect(paused(h)).toBe(true);
  expect(run.pushes).toHaveLength(1);
});
