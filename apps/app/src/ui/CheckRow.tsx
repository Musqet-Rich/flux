import type { ReactElement, ReactNode } from 'react';
import { useId } from 'react';

interface Props {
  label: string;
  isOn: boolean;
  isOff: boolean;
  pick: (isOn: boolean) => void;
  about: ReactNode;
}

// Something that is so or not. `isOff`: it cannot be changed now.
export const CheckRow = ({ label, isOn, isOff, pick, about }: Props): ReactElement => {
  const id = useId();
  return (
    <div className="setting">
      <label className="set">
        <span>{label}</span>
        <input
          type="checkbox"
          checked={isOn}
          disabled={isOff}
          aria-describedby={id}
          onChange={({ target }) => {
            pick(target.checked);
          }}
        />
      </label>
      <div id={id} className="small muted">
        {about}
      </div>
    </div>
  );
};
