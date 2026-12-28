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
  // All about one, on a few lines. Of those who let it in or accuse it no more than three.
  whole: (member: Member) => string;
  // The same, and all of those, each on a line of its own.
  withAll: (member: Member) => string;
}

const titled = (title: string, lines: readonly string[]): string =>
  lines.length === 0 ? '' : `\n\n${title}:\n${lines.map((line) => `    ${line}`).join('\n')}`;

export const memberText = (members: Members, self: string): MemberText => {
  const names = new Map(members.all().map((one) => [one.id, quotedName(one.name)]));
  const heard = new Map(members.all().map((one) => [one.id, one.heard]));
  const age = (id: string): number => (id === self ? -Infinity : (heard.get(id) ?? Infinity));
  // This box and those it has known longest come first: what a thief adds must not hide them.
  const sorted = (ids: readonly string[]): string[] =>
    ids.toSorted((one, other) => age(one) - age(other));
  const list = (ids: readonly string[], write: (id: string) => string): string => {
    const first = sorted(ids).slice(0, mostNamed);
    const rest = ids.length - first.length;
    return `${first.map((id) => write(id)).join(', ')}${rest > 0 ? ` and ${rest} more` : ''}`;
  };
  const name = (id: string): string => {
    if (id === self) return 'this box';
    return names.get(id) ?? id;
  };
  // With the id, as one that is removed already is not in the list.
  const withId = (id: string): string => (name(id) === id ? id : `${name(id)} (id ${id})`);
  const allOf = (ids: readonly string[]): string[] => sorted(ids).map((id) => withId(id));
  const trouble = ({ standing, namedBy }: Member): string => {
    if (standing === 'dispute') {
      return `\n    Refused: ${list(namedBy, withId)} ${namedBy.length > 1 ? 'say' : 'says'} that it was removed. \`fluxd members remove\` with the id of the one you do not trust settles it.`;
    }
    if (standing === 'removed') return '\n    Removed for good.';
    return standing === 'unanswered'
      ? '\n    Refused: it was added only through what is removed now, and nobody has said "keep".'
      : '';
  };
  const brief = (member: Member): string => {
    const from = member.id === self ? '' : `, added through ${list(member.through, name)}`;
    const first = `${name(member.id)}, ${types[member.type]}${from}, first heard of ${moment.write(member.heard)}`;
    return `${first}\n    id ${member.id}${trouble(member)}`;
  };
  return {
    name,
    whole: (member) => {
      const { id, through, namedBy } = member;
      // Whoever comes first need not be the one that is right, or the thief.
      const isCut = Math.max(through.length, namedBy.length) > mostNamed;
      const more = `\n    Those not named here can matter as much: \`fluxd members ${id}\` names all.`;
      return `${brief(member)}${isCut ? more : ''}`;
    },
    withAll: (member) => {
      const through = titled('Added through', allOf(member.through));
      return `${brief(member)}${through}${titled('Said to be removed by', allOf(member.namedBy))}`;
    },
  };
};
