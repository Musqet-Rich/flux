import { expect, test } from 'vitest';

import { routerHarness } from '../../test/router-harness.ts';
import { openDatabase } from '../open-database.ts';
import { treeIndex } from '../tree/tree-index.ts';
import { createRoutingMarks } from './create-routing-marks.ts';
import { relayMarks } from './relay-marks.ts';

// § 13's relay marks across a move (ADR 0042, relay-marks.ts `moved`), over a real tree and
// marks table: a mark stays while its relaying manager stays an ancestor of the marked session.
// Tree: fm > g, g2; g > c, c2, o.

const marked = (marks: { [mark: string]: string }) => {
  const store = createRoutingMarks(openDatabase(':memory:'));
  for (const [session, by] of Object.entries(marks)) store.setRelay(session, by);
  return store;
};

const tree = () => treeIndex(routerHarness().sessions);

test("detaching a manager clears its subtree's marks by those above it, keeps its own", () => {
  const marks = marked({ c: 'fm', c2: 'g' });
  relayMarks.moved(marks, tree(), 'g', null);
  expect([marks.relayOf('c'), marks.relayOf('c2')]).toEqual([null, 'g']);
});

test('a re-parent keeps a mark whose manager stays an ancestor, and clears one that does not', () => {
  const marks = marked({ c: 'fm', c2: 'g' });
  relayMarks.moved(marks, tree(), 'c', 'g2');
  relayMarks.moved(marks, tree(), 'c2', 'g2');
  expect([marks.relayOf('c'), marks.relayOf('c2')]).toEqual(['fm', null]);
});

test("moving a manager under another keeps its descendants' marks by it and by the new line", () => {
  const marks = marked({ c: 'g', c2: 'fm' });
  relayMarks.moved(marks, tree(), 'g', 'g2');
  expect([marks.relayOf('c'), marks.relayOf('c2')]).toEqual(['g', 'fm']);
});

// An archive forgets the session's marks (session-lifecycle.ts, the router's `forget`), so an
// archived descendant never carries one into a later move.
test("forgetting a session's marks clears its relay mark", () => {
  const marks = marked({ c: 'fm' });
  marks.forget('c');
  expect(marks.relayOf('c')).toBeNull();
});
