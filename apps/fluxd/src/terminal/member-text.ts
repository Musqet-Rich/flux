import type { Members } from '../members/members.ts';
import type { Member } from '../members/standings.ts';
import { moment } from './moment.ts';
import { quotedName } from './quoted-name.ts';

// A thief can have any number of members name each other, so the text would grow with its square.
const mostNamed = 3;

const types = { app: 'app', full: 'full box', limited: 'limited box' };

// How members are shown at the terminal, as they are when this is made. `self` is this box.
export interface MemberText {
  // The name it gave itself, in quotes, as it may say anything. Its id if it has none.
  name: (id: string) => string;
  // All about one, on two lines or three.
  whole: (member: Member) => string;
}

export const memberText = (members: Members, self: string): MemberText => {
  const names = new Map(members.all().map((one) => [one.id, quotedName(one.name)]));
  const heard = new Map(members.all().map((one) => [one.id, one.heard]));
  const age = (id: string): number => (id === self ? -Infinity : (heard.get(id) ?? Infinity));
  // This box and those it has known longest come first: what a thief adds must not hide them.
  const list = (ids: readonly string[], write: (id: string) => string): string => {
    const first = ids.toSorted((one, other) => age(one) - age(other)).slice(0, mostNamed);
    const rest = ids.length - first.length;
    return `${first.map((id) => write(id)).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
  };
  const name = (id: string): string => {
    if (id === self) return 'this box';
    return names.get(id) ?? id;
  };
  const trouble = ({ standing, namedBy }: Member): string => {
    if (standing === 'dispute') {
      // With the ids, as one that is removed already is not in the list.
      const by = list(namedBy, (id) => (name(id) === id ? id : `${name(id)} (id ${id})`));
      return `\n    Refused: ${by} ${namedBy.length > 1 ? 'say' : 'says'} that it was removed. \`fluxd members remove\` with the id of the one you do not trust settles it.`;
    }
    return standing === 'unanswered'
      ? '\n    Refused: it was added only through what is removed now, and nobody has said "keep".'
      : '';
  };
  return {
    name,
    whole: (member) => {
      const from = member.id === self ? '' : `, added through ${list(member.through, name)}`;
      const first = `${name(member.id)}, ${types[member.type]}${from}, first heard of ${moment.write(member.heard)}`;
      return `${first}\n    id ${member.id}${trouble(member)}`;
    },
  };
};
