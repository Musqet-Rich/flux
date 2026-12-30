import type { ReactElement, ReactNode } from 'react';
import { useRef } from 'react';

import { downloadText } from '../files/download-text.ts';
import type { Wanted } from '../files/downloads.ts';
import { useDownload } from '../hooks/useDownload.ts';
import { useWatched } from '../hooks/useWatched.ts';
import type { AppParts } from '../page/app-parts.ts';
import { DownloadState } from './DownloadState.tsx';

interface Props {
  parts: Pick<AppParts, 'connection' | 'downloads'>;
  file: Wanted;
  // The version that was given to the person, if it was.
  given?: string | undefined;
  // What the button is about, if it is more than a button.
  children?: ReactNode;
}

// A press gets a file from the shared folder of its box onto this device.
export const DownloadFile = ({ parts, file, given, children }: Props): ReactElement => {
  const { now, isBusy, press, stop } = useDownload(parts, file);
  const isUp = useWatched(parts.connection).state === 'ready';
  const button = useRef<HTMLButtonElement>(null);
  const word = downloadText.press(now?.state);
  const cancel = (): void => {
    stop();
    // The button that was pressed is gone, and had the focus.
    button.current?.focus();
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className={children === undefined ? 'btn' : 'file'}
        aria-disabled={isBusy}
        onClick={() => {
          if (!isBusy) press();
        }}
      >
        {children === undefined ? (
          word
        ) : (
          <>
            {children} {isBusy ? null : <span className="small">{word}</span>}
          </>
        )}
      </button>
      <DownloadState
        {...{ name: file.name, now, given, isUp }}
        stop={isBusy || now?.state === 'ready' ? cancel : undefined}
      />
    </>
  );
};
