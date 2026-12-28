import type { Members } from '../members/members.ts';
import { CommandFailedError } from './command-failed-error.ts';
import { memberText } from './member-text.ts';
import { presentMembers } from './present-members.ts';
import type { Terminal } from './terminal.ts';

// `fluxd members`: all members, and who is refused here and why. With an id only that one, and with
// it all that the list leaves out.
export const membersCommand = (
  terminal: Terminal,
  members: Members,
  self: string,
  id?: string,
): void => {
  const text = memberText(members, self);
  if (id !== undefined) {
    const one = members.all().find((member) => member.id === id);
    if (one === undefined) {
      throw new CommandFailedError(`there is no member ${id}. \`fluxd members\` shows all.`);
    }
    terminal.say(text.withAll(one));
    return;
  }
  for (const member of presentMembers(members)) terminal.say(text.whole(member));
  const removed = members.all().length - presentMembers(members).length;
  if (removed > 0) terminal.say(`\nRemoved for good: ${removed}`);
};
