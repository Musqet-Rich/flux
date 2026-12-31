import type { BoxUpdate } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import { quotedTitle } from '../session/quoted-title.ts';
import { team } from '../team/team.ts';
import type { BoxUpdates } from '../update/box-updates.ts';
import { CommandFailedError } from './command-failed-error.ts';
import { moment } from './moment.ts';
import type { Terminal } from './terminal.ts';

export interface UpdateCommandParts {
  readonly updates: Pick<BoxUpdates, 'begin' | 'hurry' | 'underWay'> | undefined;
  readonly store: LogStore;
}

const most = 10;

const waitsFor = ({ sessions, until }: BoxUpdate, store: LogStore): string => {
  const all = sessions ?? [];
  const lines = all
    .slice(0, most)
    .map((one) => `  ${quotedTitle(team.row(store, one)?.title, '') || one}`);
  const more = all.length > most ? [`  and ${all.length - most} more`] : [];
  const count = all.length === 1 ? 'one session' : `${all.length} sessions`;
  return [
    `Waiting for ${count} at work, until ${moment.write(until ?? 0)} at the latest. No new turn begins meanwhile.`,
    ...lines,
    ...more,
    'With `fluxd update --now` it does not wait: their turns are cut, and carry on after it.',
  ].join('\n');
};

const words = (value: BoxUpdate, store: LogStore): string | undefined => {
  const version = value.version ?? '';
  if (value.state === 'looking') return 'Looking for a newer version.';
  if (value.state === 'loading') {
    const passedOver =
      value.passedOver === true
        ? 'Something that calls itself newer still is not signed as a release of fluxd is, so it is left out.\n'
        : '';
    const takenBack =
      value.takenBack === true
        ? `${version} is the one that this box was taken back from. It is put in force again now.\n`
        : '';
    return `${passedOver}${takenBack}Loading ${version} and checking it. It goes on if you close this terminal.`;
  }
  if (value.state === 'waiting') return waitsFor(value, store);
  if (value.state === 'restarting') {
    return `${version} is in force. fluxd ends now, and its service starts it again in some seconds.`;
  }
  if (value.state === 'newest') return 'There is no newer version.';
  if (value.state === 'placed') {
    return `${version} is in force from the next start. This fluxd is not run as a service, so it goes on as it is: stop it and start it again.`;
  }
  return undefined;
};

// `fluxd update`, also with `--now`.
export const updateCommand = async (
  terminal: Terminal,
  isNow: boolean,
  { updates, store }: UpdateCommandParts,
): Promise<void> => {
  if (!updates) throw new CommandFailedError('this fluxd cannot be updated.');
  if (updates.underWay) {
    const { version } = updates.underWay;
    if (isNow && updates.hurry()) {
      terminal.say('An update is under way already, and does not wait any more.');
      return;
    }
    const to = version === null ? '' : ` to ${version}`;
    throw new CommandFailedError(`an update${to} is under way already.`);
  }
  const last = await updates.begin({
    now: isNow,
    tell: (value) => {
      const text = words(value, store);
      if (text !== undefined) terminal.say(text);
    },
  });
  if (last === undefined) throw new CommandFailedError('fluxd is ending.');
  if (last.state === 'failed') {
    throw new CommandFailedError(`it was not updated, and goes on as it is. ${last.why ?? ''}`);
  }
};
