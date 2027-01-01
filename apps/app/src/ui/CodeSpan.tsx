import type { KeyboardEvent, MouseEvent, ReactElement } from 'react';
import { useContext, useLayoutEffect, useRef } from 'react';

import { copyStops } from '../page/copy-stops.ts';
import type { Copy } from '../page/copy-context.ts';
import { copyContext } from '../page/copy-context.ts';
import { CodeText } from './CodeText.tsx';

// Whether a part of it was just selected, which is no press.
const isSelected = (one: Element): boolean => {
  const selection = getSelection();
  return selection?.isCollapsed === false && selection.getRangeAt(0).intersectsNode(one);
};

// Further than a hand shakes, in pixels. A drag may leave nothing selected, and is still no press.
const DRAG = 4;

const Pressed = ({ text, copy }: { text: string; copy: Copy }): ReactElement => {
  const element = useRef<HTMLElement>(null);
  const down = useRef({ x: 0, y: 0 });
  useLayoutEffect(
    () => (element.current === null ? undefined : copyStops.join(element.current)),
    [],
  );
  const typed = (event: KeyboardEvent<HTMLElement>): void => {
    const { key, currentTarget: one, repeat } = event;
    const isAlone = !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey;
    if (isAlone && (key === 'Enter' || key === ' ')) {
      if (!repeat) void copy(text, one);
    } else if (!copyStops.moved(one, event)) return;
    event.preventDefault();
  };
  const clicked = ({ detail, clientX, clientY, currentTarget }: MouseEvent<HTMLElement>): void => {
    const moved = Math.hypot(clientX - down.current.x, clientY - down.current.y);
    // Without `detail` no pointer made it, but a screen reader, say.
    if ((detail > 0 && moved > DRAG) || isSelected(currentTarget)) return;
    void copy(text, currentTarget);
  };
  // No `button`: that is a box, which does not go on in the next line.
  return (
    <code
      ref={element}
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-to-interactive-role, jsx-a11y/prefer-tag-over-role
      role="button"
      tabIndex={-1}
      title="Copy"
      data-code
      onFocus={({ currentTarget }) => {
        copyStops.focused(currentTarget);
      }}
      onKeyDown={typed}
      onMouseDown={({ clientX: x, clientY: y }) => {
        down.current = { x, y };
      }}
      onClick={clicked}
    >
      <CodeText text={text} />
    </code>
  );
};

// Code in a sentence. A press copies it as it was written, with what is only a mark here.
export const CodeSpan = ({ text, isInLink }: { text: string; isInLink: boolean }): ReactElement => {
  const copy = useContext(copyContext);
  return copy === undefined || isInLink ? (
    <code>
      <CodeText text={text} />
    </code>
  ) : (
    <Pressed text={text} copy={copy} />
  );
};
