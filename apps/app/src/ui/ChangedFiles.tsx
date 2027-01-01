import type { ChangedFile, Requests } from '@flux/protocol';
import type { ReactElement } from 'react';
import { useEffect, useRef } from 'react';

import { changeText } from '../details/change-text.ts';
import { FileIcon } from './FileIcon.tsx';

interface Props {
  list: Requests['diff.list']['result'];
  // The path of the one that is shown beside them.
  shown: string | undefined;
  // The path of the one that was open last.
  last: string | undefined;
  open: (file: Pick<ChangedFile, 'path' | 'was'>) => void;
}

const Count = ({ file }: { file: ChangedFile }): ReactElement => {
  const { added, removed, binary } = file;
  const text = changeText.count(file);
  if (binary === true || added === undefined || removed === undefined) {
    return <span className="small muted">{text}</span>;
  }
  return (
    <span className="small count">
      <span aria-hidden="true">
        <span className="ok">+{added}</span> <span className="bad">-{removed}</span>
      </span>
      <span className="unseen">{text}</span>
    </span>
  );
};

// Each file that a session has changed, with how many lines. One opens at a press.
export const ChangedFiles = ({ list, shown, last, open }: Props): ReactElement => {
  const { files } = list;
  const rows = useRef<HTMLUListElement>(null);
  const first = useRef(last);
  // Back from a file, the focus is where it was before.
  useEffect(() => {
    if (document.activeElement !== document.body) return;
    [...(rows.current?.querySelectorAll<HTMLElement>('button') ?? [])]
      .find(({ dataset }) => dataset['path'] === first.current)
      ?.focus();
  }, []);
  return (
    <>
      {files.length === 0 ? <p className="muted">No changes yet.</p> : null}
      <ul className="lis" ref={rows}>
        {files.map((file) => (
          <li key={file.path}>
            <button
              type="button"
              className="li"
              data-path={file.path}
              aria-current={file.path === shown ? 'true' : undefined}
              onClick={() => {
                open(file);
              }}
            >
              <FileIcon name={file.path} type={file.type} />
              <span className="grow">
                <bdi>{file.path}</bdi>{' '}
                <span className="sub small muted">{changeText.about(file)}</span>
              </span>{' '}
              <Count file={file} />
            </button>
          </li>
        ))}
      </ul>
      {changeText.listLimits(list).map((text) => (
        <p key={text} className="small muted">
          {text}
        </p>
      ))}
    </>
  );
};
