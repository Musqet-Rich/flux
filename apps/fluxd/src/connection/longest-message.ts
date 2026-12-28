import { limits } from '@flux/protocol';

// Of one message to a member, in bytes. A little below what the channel takes, as a text that does
// not get smaller by packing has to fit into one frame with what sealing adds.
export const longestMessage: number = limits.message - 1024;
