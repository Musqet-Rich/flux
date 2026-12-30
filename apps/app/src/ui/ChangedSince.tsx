import type { ReactElement } from 'react';

// What the changed files of a session are held against.
export const ChangedSince = ({ branch }: { branch: string | undefined }): ReactElement => (
  <p>
    {branch === undefined ? (
      'What is not committed in the folder of this session.'
    ) : (
      <>
        Since this session left <bdi className="mono">{branch}</bdi>, committed or not.
      </>
    )}
  </p>
);
