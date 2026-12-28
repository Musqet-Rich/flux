import type { Candidate, MemberType } from '@flux/protocol';

import { shownName } from '../members/shown-name.ts';
import type { Question } from './pairing-screen.ts';

const warningFor = (as: Candidate['as'], type: MemberType): Question['warning'] => {
  if (as === undefined) return 'says_nothing';
  if ((as === 'app') === (type === 'app')) return undefined;
  return as === 'app' ? 'says_app' : 'says_box';
};

// The question about a newcomer with the id `member`, at a link that makes it a `type`.
export const askAbout = (
  { digits, name, as }: Candidate,
  { member, type }: { member: string; type: MemberType },
): Question => {
  const warning = warningFor(as, type);
  return Object.freeze({
    id: crypto.randomUUID(),
    member,
    digits,
    name: shownName(name),
    type,
    ...(warning === undefined ? {} : { warning }),
  });
};
