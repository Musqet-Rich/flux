import type { ReactElement } from 'react';
import { useLayoutEffect, useRef } from 'react';

// The title of a step that has taken the place of another. It takes the focus, as what had it is
// gone, and so a screen reader says where one is.
export const StepTitle = ({ text }: { text: string }): ReactElement => {
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    title.current?.focus();
  }, []);
  return (
    <h4 ref={title} tabIndex={-1}>
      {text}
    </h4>
  );
};
