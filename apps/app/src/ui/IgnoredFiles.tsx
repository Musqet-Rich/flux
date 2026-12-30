import type { ReactElement } from 'react';

const most = 20;

const isFolder = (name: string): boolean => name.endsWith('/');

interface Props {
  // The first of them, as the box names them.
  first: readonly string[];
  // How many there are.
  count: number;
}

// The files that git ignores and that go with a worktree, and how many more there are. Files come
// before folders: a folder such as `node_modules` can mostly be made again, an `.env` cannot.
export const IgnoredFiles = ({ first, count }: Props): ReactElement | null => {
  if (count === 0) return null;
  const files = first.filter((name) => !isFolder(name));
  const shown = [...files, ...first.filter((name) => isFolder(name))].slice(0, most);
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
