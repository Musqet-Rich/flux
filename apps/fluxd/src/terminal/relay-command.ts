import { settings } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import type { Members } from '../members/members.ts';
import { relayAddress } from '../relay-address.ts';
import type { UnsetRelay } from '../unset-relay.ts';
import { askYesNo } from './ask-yes-no.ts';
import { CommandFailedError } from './command-failed-error.ts';
import { relayWarning } from './relay-warning.ts';
import type { Terminal } from './terminal.ts';

export interface RelayOptions {
  // This box.
  self: string;
  members: Pick<Members, 'isFull'>;
  store: Pick<LogStore, 'values' | 'append'>;
  // Where it can be reached now, the first one first.
  relays: () => readonly string[];
  // Where it goes without the setting.
  unset: UnsetRelay;
}

// Never an address that is none: an app can store anything, also a password or what a terminal obeys.
const shown = (address: string): string => relayAddress(address) ?? '(not an address of a relay)';

const settingIn = ({ store, unset }: RelayOptions): string => {
  const set = store.values('setting').find(({ body }) => body.name === 'relays')?.body.value;
  const instead = `so this box goes to ${unset.name}.`;
  if (set === undefined || set === null) return `The setting \`relays\` is not set, ${instead}`;
  const addresses = settings.resolve('relays', set, 'full') ?? [];
  const isOfUse = addresses.some((address) => relayAddress(address) !== undefined);
  if (!isOfUse) return `The setting \`relays\` names no relay and is of no use, ${instead}`;
  const all = `The setting \`relays\` is ${addresses.map((one) => shown(one)).join(', ')}. It holds for all boxes.`;
  return addresses.length === 1 ? all : `${all} A box is only at the first relay in it.`;
};

const show = (terminal: Terminal, options: RelayOptions): void => {
  terminal.say(`The relay of this box is ${options.relays()[0] ?? ''}`);
  terminal.say(settingIn(options));
};

const addressIn = (given: string): string => {
  const address = relayAddress(given);
  if (address !== undefined) return address;
  throw new CommandFailedError(
    'that is no address of a relay. It is like https://relay.example.com, and may begin with http:// only on this machine.',
  );
};

const write = (store: RelayOptions['store'], value: string[] | null): void => {
  try {
    store.append([{ kind: 'setting', body: { name: 'relays', value } }]);
  } catch (error) {
    if (!(error instanceof DiskFullError)) throw error;
    throw new CommandFailedError(
      'it could not be stored, as the disk is full. Nothing has changed.',
    );
  }
};

// `fluxd relay`, also with `set <address>` or `clear`. It works when no app can reach this box, as
// the setting is wrong. `to`: null clears it, and without it nothing changes.
export const relayCommand = async (
  terminal: Terminal,
  to: string | null | undefined,
  options: RelayOptions,
): Promise<void> => {
  if (to === undefined) {
    show(terminal, options);
    return;
  }
  const { self, members, store, relays, unset } = options;
  if (!members.isFull(self)) {
    throw new CommandFailedError('this is a limited box, and its settings come from the others.');
  }
  const address = to === null ? null : addressIn(to);
  show(terminal, options);
  terminal.say(`\n${relayWarning({ old: relays()[0] ?? '', to: address, unset })}\n`);
  const question = address === null ? 'Clear the setting?' : `Set it to ${address}?`;
  if (!(await askYesNo(terminal, question))) {
    terminal.say('Nothing was changed.');
    return;
  }
  write(store, address === null ? null : [address]);
  terminal.say(`Done. This box is at ${relays()[0] ?? ''} in a few seconds.`);
};
