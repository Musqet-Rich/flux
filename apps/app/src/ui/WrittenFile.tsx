import type { ReactElement } from 'react';
import { useState } from 'react';

import type { FileContent } from '../files/file-content.ts';
import { FileLines } from './FileLines.tsx';
import { Markdown } from './Markdown.tsx';

const isMarkdown = /\.(?:md|markdown)$/iu;

interface Props {
  name: string;
  content: Extract<FileContent, { is: 'text' }>;
}

// A file with text in it. Markdown is formatted as the words of an agent are, so nothing in it loads
// or runs, and its source is a press away.
export const WrittenFile = ({ name, content: { texts, isUtf8 } }: Props): ReactElement => {
  const [isSource, setIsSource] = useState(false);
  const mayFormat = isMarkdown.test(name);
  return (
    <>
      {mayFormat ? (
        <button
          type="button"
          className="btn to-all"
          onClick={() => {
            setIsSource(!isSource);
          }}
        >
          {isSource ? 'Show it formatted' : 'Show the source'}
        </button>
      ) : null}
      {isUtf8 ? null : (
        <p className="small muted">This text is not UTF-8, so some letters may be wrong.</p>
      )}
      {mayFormat && !isSource ? (
        <div className="ag">
          <Markdown text={texts.join('')} />
        </div>
      ) : (
        <FileLines texts={texts} />
      )}
    </>
  );
};
