import type { SessionRow } from '@flux/protocol';

import type { ToolAnswer } from '../agent/agent.ts';
import { team } from '../team/team.ts';
import type { ToolPlace } from './flux-tool.ts';
import type { Came } from './give-orders.ts';
import { sendTargets } from './send-targets.ts';

// More than anybody has waiting.
const most = 100;

const badIds =
  'Say in "withdraw" which order: the id that the answer to it named, or a list of ids. Give nothing else with it.';
const notHere = 'not withdrawn. No order to a session of your team has that id.';
const tooLate =
  'too late, its agent was given it already. If something else is wanted now, send that as another order.';

const idsIn = (withdraw: unknown): readonly string[] | undefined => {
  const list: readonly unknown[] = Array.isArray(withdraw) ? withdraw : [withdraw];
  const ids = list.filter((one): one is string => typeof one === 'string' && one.trim() !== '');
  return ids.length === 0 || ids.length < list.length || ids.length > most
    ? undefined
    : [...new Set(ids.map((one) => one.trim()))];
};

const wordsFor = ({ result }: Came): string => {
  if (!result)
    return 'it is taken back as soon as this box can, if its agent was not given it by then.';
  if (result.state !== 'done') return 'not withdrawn. You do not lead that session any more.';
  const { answer } = result;
  const inTime = typeof answer === 'object' && answer !== null && 'inTime' in answer;
  return inTime && answer.inTime === true ? 'withdrawn. Its agent never got it.' : tooLate;
};

// Takes back orders whose agents were not given them yet (6-director, 3.2). Gives a text for each, or one
// that says what is wrong with all of it.
export const withdrawOrders = async (
  place: ToolPlace,
  manager: SessionRow,
  { withdraw, ...more }: Readonly<Record<string, unknown>>,
): Promise<ToolAnswer> => {
  const { store } = place;
  const ids = idsIn(withdraw);
  const isAlone = Object.values(more).every((one) => one === undefined || one === null);
  if (!ids || !isAlone) return { text: `Nothing was withdrawn. ${badIds}`, failed: true };
  const found = ids.flatMap((id) => {
    const order = store.command(id)?.body;
    const row = order && team.row(store, order.to);
    const isOne = order?.name === 'session.send' && order.by.startsWith('session:');
    return row && isOne && team.leads(store, manager, row) ? [{ id, row }] : [];
  });
  const came =
    found.length === 0
      ? []
      : await place.orders(
          found.map(({ id, row }) => ({
            to: row.session,
            name: 'cancel',
            args: { command: id },
          })),
        );
  const lines = ids.map((id) => {
    const at = found.findIndex((one) => one.id === id);
    const [one, result] = [found[at], came[at]];
    return one && result
      ? `${id}, to ${sendTargets.nameOf(one.row)}: ${wordsFor(result)}`
      : `${sendTargets.shown(id)}: ${notHere}`;
  });
  return { text: lines.join('\n'), failed: found.length === 0 };
};
