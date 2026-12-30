// Boxes that each break one promise about a team. Not a test itself.
import { network } from '../src/network.ts';
import type { Broken } from './spoil.ts';
import { spoil } from './spoil.ts';

const { params, texts, command, rows } = spoil;

const closing =
  'an app does not close a session as its manager, and the box says that the operator did it';

const asDirector =
  'one that is opened as the Director is it at once, and only in place of the one that was seen';

export const brokenTeams: readonly Broken[] = [
  {
    check: closing,
    // It does what the app asks.
    toBox: command('session.update', (order) => ({
      ...order,
      name: 'session.model',
      args: { model: null },
    })),
  },
  {
    check: closing,
    toApp: rows((row) =>
      row.place ? { ...row, place: { ...row.place, by: `${network.workshop}-somebody` } } : row,
    ),
  },
  {
    check: asDirector,
    // An ordinary session, as an older box would open.
    toBox: command('session.open', ({ args, ...order }) => {
      const { asDirector: _asked, ...others } = args ?? {};
      return { ...order, args: others };
    }),
  },
  {
    check: asDirector,
    // Whatever was chosen since.
    toBox: command('session.open', (order) =>
      order.args?.['asDirector'] === undefined
        ? order
        : { ...order, args: { ...order.args, asDirector: { stamp: 1_000_000 } } },
    ),
  },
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
  {
    check: 'the Director is not deleted or settled, nor a Lead while it has open Builders',
    // It counts wrong.
    toApp: () => (message) =>
      message.error === undefined
        ? message
        : {
            ...message,
            error: {
              ...message.error,
              text: String(message.error.text).replace(/has 2 open/u, 'has 3 open'),
            },
          },
  },
  {
    check:
      'a team is settled one by one, the Lead last, and the operator brings it back over the limit',
    // It brings nobody back.
    toBox: params('value.set', (change) =>
      JSON.stringify(change).includes('"value":null') &&
      JSON.stringify(change).includes('"name":"place"')
        ? { ...change, body: { name: 'place', value: { place: 'normal' } } }
        : change,
    ),
  },
  {
    check: 'the one that was the Director is like any other once another is, and keeps no Lead',
    // The first one stays it.
    toBox: () => {
      let first: unknown;
      return (message) => {
        const body = message.params?.['body'];
        if (message.method !== 'value.set' || !JSON.stringify(body).includes('"director"')) {
          return message;
        }
        first ??= body;
        return { ...message, params: { ...message.params, body: first } };
      };
    },
  },
];
