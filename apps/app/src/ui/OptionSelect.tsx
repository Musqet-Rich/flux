import type { ReactElement } from 'react';

interface Props<T> {
  value: T;
  // One of them has the value.
  options: readonly { value: T; name: string; isOff?: boolean }[];
  isOff: boolean;
  pick: (value: T) => void;
  // The id of what describes it.
  about?: string;
}

// A list to choose from whose values need not be texts, as one can be `null`. They go by their
// places in it.
export const OptionSelect = <T,>(props: Props<T>): ReactElement => {
  const { value, options, isOff, pick, about } = props;
  return (
    <select
      value={options.findIndex((one) => one.value === value)}
      disabled={isOff}
      aria-describedby={about}
      onChange={({ target }) => {
        const chosen = options[Number(target.value)];
        if (chosen !== undefined) pick(chosen.value);
      }}
    >
      {options.map(({ name, isOff: isOneOff = false }, at) => (
        <option key={`${name} ${String(at)}`} value={at} disabled={isOneOff}>
          {name}
        </option>
      ))}
    </select>
  );
};
