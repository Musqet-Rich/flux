import type { ReactElement, ReactNode } from 'react';
import { useId } from 'react';

import { OptionSelect } from './OptionSelect.tsx';

interface Props<T> {
  label: string;
  value: T;
  // One of them has the value.
  options: readonly { value: T; name: string }[];
  isOff?: boolean;
  pick: (value: T) => void;
  // What it does, and when a change applies.
  about: ReactNode;
  // How the last change stands.
  children?: ReactNode;
}

// A few values to choose from, with what there is to know of them below.
export const SelectRow = <T,>(props: Props<T>): ReactElement => {
  const { label, value, options, isOff = false, pick, about, children } = props;
  const id = useId();
  return (
    <div className="setting">
      <label className="set">
        <span>{label}</span>
        <OptionSelect {...{ value, options, isOff, pick }} about={id} />
      </label>
      <div id={id} className="small muted">
        {about}
      </div>
      {children}
    </div>
  );
};
