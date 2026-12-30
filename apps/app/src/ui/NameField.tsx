import type { ReactElement } from 'react';

interface Props {
  // What there is without a name of its own.
  usual: string;
  value: string;
  isOff: boolean;
  type: (text: string) => void;
}

export const NameField = ({ usual, value, isOff, type }: Props): ReactElement => (
  <label className="grow">
    <span className="small muted">Name, on all your devices</span>
    <input
      type="text"
      maxLength={60}
      autoComplete="off"
      placeholder={usual}
      value={value}
      disabled={isOff}
      onChange={({ target }) => {
        type(target.value);
      }}
    />
  </label>
);
