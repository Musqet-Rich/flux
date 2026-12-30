import type { ReactElement } from 'react';

const most = 5;

interface Props {
  // The first of them, as the box names them.
  first: readonly string[];
  // How many there are.
  count: number;
}

// The files that git ignores and that go with a worktree: the first few and how many more.
export const IgnoredFiles = ({ first, count }: Props): ReactElement | null => {
  if (count === 0) return null;
  const shown = first.slice(0, most);
  const more = count - shown.length;
  return (
    <>
      <p>What git ignores goes too, and cannot be brought back:</p>
      <ul className="names">
        {shown.map((name) => (
          <li key={name}>
            <code dir="auto">{name}</code>
          </li>
        ))}
        {more > 0 ? <li>and {more} more</li> : null}
      </ul>
    </>
  );
};
