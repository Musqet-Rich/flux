import type { ReactElement } from 'react';

import { sizeText } from '../files/size-text.ts';
import type { MessageFiles } from '../hooks/useFiles.ts';
import { FileIcon } from './FileIcon.tsx';
import { Icon } from './Icon.tsx';

const words: ReadonlyMap<string, string> = new Map([
  ['making', 'Being made ready'],
  ['unread', 'Cannot be read'],
]);

// The files that go with what is written, each of which can be taken away.
export const AttachedList = ({
  files: { all, said, remove },
  isStill,
}: {
  files: Pick<MessageFiles, 'all' | 'said' | 'remove'>;
  isStill: boolean;
}): ReactElement => (
  <>
    {all.length === 0 ? null : (
      <ul className="chips" aria-label="Attached files">
        {all.map(({ id, name, size, state }) => (
          <li key={id}>
            <FileIcon name={name} />
            <span className="chip-text">
              <bdi className="ell">{name}</bdi>
              <span className="muted">{words.get(state) ?? sizeText(size)}</span>
            </span>
            <button
              type="button"
              className="ico"
              aria-label={`Remove ${name}`}
              aria-disabled={isStill}
              onClick={() => {
                if (!isStill) remove(id);
              }}
            >
              <Icon name="cross" />
            </button>
          </li>
        ))}
      </ul>
    )}
    <output className={said === undefined ? undefined : 'said small'}>{said}</output>
  </>
);
