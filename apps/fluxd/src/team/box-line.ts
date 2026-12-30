import { ids } from '@flux/protocol';
import { availableParallelism, loadavg } from 'node:os';

import type { LogStore } from '../log/log-store.ts';
import { quotedName } from '../session/quoted-name.ts';
import { settingOf } from '../session/setting-of.ts';

type Log = LogStore;

// The account that a box uses, by the name the operator knows it by.
const account = (log: Log, box: string): string | undefined => {
  const using = log.values('account.using').find((one) => ids.boxOf(one.log) === box);
  const id = using?.body.account ?? undefined;
  if (id === undefined) return undefined;
  const known = log.values('account').find(({ body }) => body.id === id);
  return quotedName(known?.body.name ?? id);
};

const name = (log: Log, box: string): string => {
  const said = log.values('box.info').find((one) => ids.boxOf(one.log) === box);
  return quotedName(settingOf(log, { sort: 'name', box }) ?? said?.body.name ?? box);
};

// One line for this box, which is awake, as it writes this. Every other one would get a line like it.
const line = (log: Log, box: string): string => {
  const [load = 0] = loadavg();
  return [
    `Box ${name(log, box)}, this one: awake.`,
    `Load ${load.toFixed(1)} on ${String(availableParallelism())} cores.`,
    `Account in use: ${account(log, box) ?? 'none yet'}.`,
  ].join(' ');
};

export const boxLine = { account, line };
