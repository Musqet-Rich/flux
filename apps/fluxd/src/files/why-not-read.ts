import { errorCode } from '../error-code.ts';
import { RepoError } from '../repos/repo-error.ts';

const gone = new Set(['ENOENT', 'ENOTDIR', 'ELOOP', 'ENAMETOOLONG', 'EINVAL', 'ENXIO']);
const shut = new Set(['EACCES', 'EPERM']);

// Why there is nothing to show of a file or folder, for the person. What the system says itself is
// never passed on, as the path is in it.
export const whyNotRead = (error: unknown): RepoError => {
  if (error instanceof RepoError) return error;
  const code = errorCode(error) ?? '';
  if (gone.has(code)) {
    return new RepoError('This is not in the folder of the session, or no longer.', 'not_found');
  }
  return new RepoError(
    shut.has(code)
      ? 'Flux may not read this on the box: it is shut for it.'
      : 'The box could not read this from its disk.',
  );
};
