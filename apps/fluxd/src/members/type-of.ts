import type { MemberType } from '@flux/protocol';

import type { Members } from './members.ts';

// What a member is, by its record. Also of one that is removed.
export const typeOf = (members: Pick<Members, 'all'>, id: string): MemberType | undefined =>
  members.all().find((one) => one.id === id)?.type;
