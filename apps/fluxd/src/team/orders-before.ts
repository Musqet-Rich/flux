import { commands } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { quotedName } from '../session/quoted-name.ts';
import { failedOrders } from './failed-orders.ts';
import type { FailedOrder } from './wake-facts.ts';
import { wakeWords } from './wake-words.ts';

const most = 10;
// In characters, of the text of each.
const start = 200;

const textOf = (log: LogStore, id: string): string | undefined => {
  const { name, args } = log.command(id)?.body ?? {};
  if (name !== 'session.send' && name !== 'session.open') return undefined;
  return commands.understands(name, args) ? args.message.text : undefined;
};

const lineOf = (log: LogStore, order: FailedOrder, now: number): string => {
  const text = textOf(log, order.id) ?? '';
  const line = wakeWords.orderLine(order, now);
  if (text === '') return line;
  return `${line} It begins with: ${quotedName(text.slice(0, start))}`;
};

// The orders of former Directors that came to nothing and that they were never told of. Nobody else hears
// of them, so the next one does (6-director, 3.1). It gives them anew if it wants to: they do not count
// as its own.
export const ordersBefore = (
  log: LogStore,
  formers: readonly string[],
  now: number,
): readonly string[] => {
  const all = formers.flatMap((one) => [...failedOrders(log, one)]);
  if (all.length === 0) return [];
  const more = all.length - most;
  const words = [
    'These orders of the Director before you came to nothing, as Flux would have told that one:',
    ...all.slice(0, most).map((one) => lineOf(log, one, now)),
    ...(more > 0 ? [`- and ${String(more)} more.`] : []),
  ];
  return [words.join('\n')];
};
