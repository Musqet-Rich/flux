// Boxes that each break one promise about a team. Not a test itself.
import { network } from '../src/network.ts';
import type { Broken } from './spoil.ts';
import { spoil } from './spoil.ts';

const { params, texts, command } = spoil;

export const brokenTeams: readonly Broken[] = [
  {
    check:
      'a Lead opens under the Director and a Builder under a Lead, and nothing under a Builder',
    // It opens whatever it is asked under the Director.
    toBox: command('session.open', (order) =>
      typeof order.args?.['reportsTo'] === 'string'
        ? { ...order, args: { ...order.args, reportsTo: 'director' } }
        : order,
    ),
  },
  {
    check: 'no more are open under a Lead than the limit, also when two come together',
    toBox: params('value.set', (change) =>
      JSON.stringify(change).includes('team-limit')
        ? { ...change, body: { name: 'team-limit', value: 2 } }
        : change,
    ),
  },
  {
    check: 'no more are open under a Lead than the limit, also when two come together',
    toApp: texts(/team_full/u, 'not_possible'),
  },
  {
    check: 'the Director is not deleted or settled, nor a Lead while it has open Builders',
    toBox: params('value.set', (change) =>
      change['kind'] === 'session.deleted'
        ? { ...change, session: `${network.workshop}-quiet` }
        : change,
    ),
  },
];
