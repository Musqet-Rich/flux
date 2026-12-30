import { readFile } from 'node:fs/promises';

import type { AgentHistory, HistoryPlace } from '../agent.ts';
import { givenMessages } from './given-messages.ts';
import { matchHistory } from './match-history.ts';
import { piFiles } from './pi-files.ts';

// What Pi has read of a session, by its own history and what Flux wrote down beside it.
export const piHistory = async (
  inside: string,
  { session }: Pick<HistoryPlace, 'session'>,
): Promise<AgentHistory | undefined> => {
  const files = piFiles(inside, session);
  const lines = givenMessages(files.given).all();
  const path = await files.newest();
  if (path === undefined && !lines.some(({ line }) => line === 'done')) return undefined;
  return matchHistory(lines, path === undefined ? '' : await readFile(path, 'utf8'));
};
