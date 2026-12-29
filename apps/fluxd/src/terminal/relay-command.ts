import type { LogStore } from '../log/log-store.ts';
import { DiskFullError } from '../log/disk-full-error.ts';
import type { Members } from '../members/members.ts';
import { relayAddress } from '../relay-address.ts';
import { askYesNo } from './ask-yes-no.ts';
import { CommandFailedError } from './command-failed-error.ts';
import type { Terminal } from './terminal.ts';

export interface RelayOptions {
  // This box.
  self: string;
  members: Pick<Members, 'isFull'>;
  store: Pick<LogStore, 'values' | 'append'>;
  // Where it can be reached now, the first one first.
  relays: () => readonly string[];
}

const show = (terminal: Terminal, { store, relays }: RelayOptions): void => {
  const set =
    store.values('setting').find(({ body }) => body.name === 'relays')?.body.value ?? null;
  terminal.say(`The relay of this box is ${relays().join(', then ')}`);
  terminal.say(
    set === null
      ? 'The setting `relays` is not set. So it is FLUXD_RELAY, or without that the one of Flux.'
      : `The setting \`relays\` is ${JSON.stringify(set)}. It holds for all boxes.`,
  );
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

const warning = `All boxes go there, each as soon as it hears of it, and those that sleep when they wake.
If no relay is there, no app reaches them any more, and nothing goes back by itself.
Then run \`fluxd relay clear\` at each box.
`;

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
  const { self, members, store, relays } = options;
  if (!members.isFull(self)) {
    throw new CommandFailedError('this is a limited box, and its settings come from the others.');
  }
  const address = to === null ? null : addressIn(to);
  show(terminal, options);
  terminal.say(`\n${warning}`);
  const question = address === null ? 'Clear the setting?' : `Set it to ${address}?`;
  if (!(await askYesNo(terminal, question))) {
    terminal.say('Nothing was changed.');
    return;
  }
  write(store, address === null ? null : [address]);
  terminal.say(`Done. This box is at ${relays()[0] ?? ''} in a few seconds.`);
};
