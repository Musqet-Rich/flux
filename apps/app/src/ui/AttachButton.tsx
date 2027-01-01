import type { ReactElement } from 'react';
import { useId, useRef } from 'react';

import type { MessageFiles } from '../hooks/useFiles.ts';
import { Icon } from './Icon.tsx';

// Opens what the device has for this: on a phone its photos, its camera and its files.
export const AttachButton = ({
  files: { why, add },
  isStill,
}: {
  files: Pick<MessageFiles, 'why' | 'add'>;
  isStill: boolean;
}): ReactElement => {
  const input = useRef<HTMLInputElement>(null);
  const about = useId();
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={({ target }) => {
          add([...(target.files ?? [])]);
          // Or the same file could not be chosen again.
          target.value = '';
        }}
      />
      <button
        type="button"
        className="ico"
        aria-label="Attach files"
        data-tip={why}
        aria-describedby={why === undefined ? undefined : about}
        aria-disabled={isStill || why !== undefined}
        onClick={() => {
          if (isStill) return;
          // Says why it cannot.
          if (why === undefined) input.current?.click();
          else add([]);
        }}
      >
        <Icon name="clip" />
      </button>
      {why === undefined ? null : (
        <span id={about} hidden>
          {why}
        </span>
      )}
    </>
  );
};
