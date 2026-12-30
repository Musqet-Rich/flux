import { expect, test } from 'vitest';

import { madeRow, madeState } from '../../test/made-row.ts';
import { runningTurn } from './running-turn.ts';

const turn = { id: 't2', openedBy: 'message' } as const;
const quiet = { tools: [], writing: undefined };

test('compacting has a Stop, which names the turn that was last', () => {
  const state = madeState({ run: 'working', doing: 'compact', turn });
  expect(runningTurn(madeRow('one', { state }), quiet)).toEqual({ doing: undefined, stops: 't2' });
});

test('with nothing at work there is nothing to stop', () => {
  expect(runningTurn(madeRow('one', { state: madeState({ turn }) }), quiet)).toBeUndefined();
});
