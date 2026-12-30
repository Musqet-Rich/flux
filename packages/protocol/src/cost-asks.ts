import { fields } from './fields.ts';
import type { Guard } from './guards.ts';
import { guards } from './guards.ts';
import { ids } from './ids.ts';

// What a session has cost so far, for an app, which has only the turns it has loaded.
export interface CostRequests {
  // `dollars`: all turns together by the agent's own figures, or `null` if none has one. `unpriced`:
  // the models that were used without a price that is known, so the sum lacks those. Neither is there
  // before the first turn has ended. A box of an earlier 3.0 says `unsupported`.
  'session.cost': {
    params: { session: string };
    result: { dollars: number | null; unpriced: string[] };
  };
}

type Half<H extends 'params' | 'result'> = {
  [M in keyof CostRequests]: Guard<CostRequests[M][H]>;
};

const { isShape, isEither, isList, isNumber } = guards;

const isNull = (value: unknown): value is null => value === null;

const params: Half<'params'> = {
  'session.cost': isShape<{ session: string }>({ session: ids.isSession }),
};

const results: Half<'result'> = {
  'session.cost': isShape<CostRequests['session.cost']['result']>({
    dollars: isEither(isNull, isNumber),
    unpriced: isList(fields.isName),
  }),
};

export const costAsks: { params: typeof params; results: typeof results } = { params, results };
