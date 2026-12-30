import type { SentFile } from '@flux/protocol';
import type { ReactElement } from 'react';

import { sizeText } from '../files/size-text.ts';

// A file that the agent gave the person, as one line of the chat that opens it.
export const SentLine = ({
  file: { name, size, note },
  open,
}: {
  file: SentFile;
  open: () => void;
}): ReactElement => (
  <button type="button" className="file sent-file" onClick={open}>
    <span className="grow">
      <span className="unseen">A file for you: </span>
      <bdi className="words">{name}</bdi> <span className="small muted">{sizeText(size)}</span>
      {(note ?? null) === null ? null : (
        <span className="sub small muted" dir="auto">
          {note}
        </span>
      )}
    </span>{' '}
    <span className="small">Open</span>
  </button>
);
