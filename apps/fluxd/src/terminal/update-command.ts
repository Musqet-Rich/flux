import type { BoxUpdate } from '@flux/protocol';

import type { LogStore } from '../log/log-store.ts';
import type { BoxUpdates } from '../update/box-updates.ts';
import { CommandFailedError } from './command-failed-error.ts';
import { moment } from './moment.ts';
import { sessionTitles } from './session-titles.ts';
import type { Terminal } from './terminal.ts';
import type { TerminalCommand } from './terminal-command.ts';

export interface UpdateCommandParts {
  readonly updates: Pick<BoxUpdates, 'begin' | 'hurry' | 'underWay' | 'atWork'> | undefined;
  readonly store: LogStore;
}

const waitsFor = ({ sessions, until }: BoxUpdate, store: LogStore): string => {
  const all = sessions ?? [];
  const lines = sessionTitles(all, store).map((line) => `  ${line}`);
  const count = all.length === 1 ? 'one session' : `${all.length} sessions`;
  return [
    `Waiting for ${count} at work, until ${moment.write(until ?? 0)} at the latest. No new turn begins meanwhile.`,
    ...lines,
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

// `fluxd update`, also with `--now`, and what it would wait for.
export const updateCommand = async (
  terminal: Terminal,
  command: Extract<TerminalCommand, { type: 'update' | 'at-work' }>,
  { updates, store }: UpdateCommandParts,
): Promise<void> => {
  if (!updates) throw new CommandFailedError('this fluxd cannot be updated.');
  if (command.type === 'at-work') {
    for (const line of sessionTitles(updates.atWork, store)) terminal.say(line);
    return;
  }
  const isNow = command.now;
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
