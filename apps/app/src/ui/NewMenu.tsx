import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { useId } from 'react';

import { useNewMenu } from '../hooks/useNewMenu.ts';
import type { VisiblePart } from '../page/visible-part.ts';
import { Icon } from './Icon.tsx';

// What is the same for each menu of the row.
export interface Frame {
  isPhone: boolean;
  // What the keyboard of a phone leaves free.
  visible: VisiblePart | null;
  isStill: boolean;
}

interface Props {
  // What it is for.
  title: string;
  // What is chosen in it now, in full.
  says: string;
  // The same as it stands in the row. Nothing: three dots.
  shown?: readonly string[];
  // Something in it has to be seen.
  mark?: string | undefined;
  frame: Frame;
  // What is in it. `done` closes it.
  children: (done: () => void) => ReactNode;
}

// A sheet stands on the keyboard, or that would lie over the field that is typed in.
const above = ({ top, height }: VisiblePart): CSSProperties => ({
  bottom: `calc(100% - ${String(top + height)}px)`,
  maxHeight: `${String(Math.round(height * 0.85))}px`,
});

const nameOf = ({ title, says, mark }: Props): string =>
  [says === '' ? title : `${title}: ${says}`, mark].filter(Boolean).join('. ');

// One of the quiet menus below the message of a new session. What is in it is always there, so nothing
// typed is lost when it closes.
export const NewMenu = (props: Props): ReactElement => {
  const { title, shown = [], mark, frame, children } = props;
  const { isPhone, visible, isStill } = frame;
  const { panel, button, isOpen, aims, press, close, closed } = useNewMenu(isPhone);
  const id = useId();
  const name = nameOf(props);
  return (
    <>
      <button
        ref={button}
        type="button"
        className="quiet"
        title={name}
        aria-label={name}
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        disabled={isStill}
        onPointerDown={aims}
        onClick={press}
      >
        {mark === undefined ? null : <Icon name="warning" />}
        {shown.map((text, at) => (
          <span key={`${id}${String(at)}`} className="ell" dir="auto">
            {text}
          </span>
        ))}
        <Icon name={title === 'More' ? 'dots' : 'down'} />
      </button>
      <dialog
        ref={panel}
        className="new-menu"
        popover="auto"
        style={isPhone && visible !== null ? above(visible) : undefined}
        aria-labelledby={id}
        onBeforeToggle={({ newState }) => {
          if (newState === 'closed') closed();
        }}
        onClose={closed}
      >
        <div>
          <h4 id={id}>{title}</h4>
          {children(close)}
          <button type="button" className="btn pri phone-only" onClick={close}>
            Done
          </button>
        </div>
      </dialog>
    </>
  );
};
