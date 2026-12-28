import type { SessionRow } from '@flux/protocol';

// When a session came to stand as it does.
export const sinceOf = ({ state, active }: SessionRow): number => state?.since ?? active;
