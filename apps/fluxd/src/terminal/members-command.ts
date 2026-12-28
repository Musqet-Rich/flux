import type { Members } from '../members/members.ts';
import { memberText } from './member-text.ts';
import { presentMembers } from './present-members.ts';
import type { Terminal } from './terminal.ts';

// `fluxd members`: all members, and who is refused here and why.
export const membersCommand = (terminal: Terminal, members: Members, self: string): void => {
  const text = memberText(members, self);
  for (const member of presentMembers(members)) terminal.say(text.whole(member));
  const removed = members.all().length - presentMembers(members).length;
  if (removed > 0) terminal.say(`\nRemoved for good: ${removed}`);
};
