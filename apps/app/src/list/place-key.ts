import type { SessionRow } from '@flux/protocol';

// Where a session stands among those of its part of the list, the lowest first: the newest, or
// where the operator put it. That counts until the session comes to stand so anew, or a question of
// today could be hidden below by where a row was put last week (4-session-life, 2.3). A stamp goes
// by the clock of the box that wrote it (1-log, 2.2).
export const placeKey = ({ order, stamps }: SessionRow, since: number): number =>
  typeof order === 'number' && (stamps?.order ?? 0) >= since ? order : -since;
