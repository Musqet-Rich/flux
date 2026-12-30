import type { Box } from './start-box.ts';

// The messages that the agent of a session says it has read, turn by turn.
export const readIn = (box: Box, session: string): string[][] => {
  const texts = new Map(box.bodies('msg.user', session).map(({ id, text }) => [id, text]));
  return box.bodies('turn.ended', session).map(({ read }) => read.map((id) => texts.get(id) ?? ''));
};
