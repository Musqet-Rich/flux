import type { SessionRow } from '@flux/protocol';

// What a person calls the folder of a session: by its repo, or by its own name.
export const folderName = ({ state, repo: first }: Pick<SessionRow, 'state' | 'repo'>): string => {
  const repo = state?.repo ?? first ?? undefined;
  const path = repo?.remote ?? repo?.folder ?? state?.folder ?? '';
  return path.split('/').findLast((part) => part !== '') ?? 'its folder';
};
