// A pull request on GitHub.
export interface GithubPullRequest {
  readonly owner: string;
  readonly name: string;
  readonly number: number;
}

// Only what GitHub allows in them, so that they can stand in a question and in a link as they are.
const owner = '(?<owner>[A-Za-z0-9][A-Za-z0-9-]{0,38})';
const name = String.raw`(?<name>(?!\.{1,2}[/#])[\w.-]{1,100})`;
const number = String.raw`(?<number>[1-9]\d{0,9})`;
const link = new RegExp(`^https://github\\.com/${owner}/${name}/pull/${number}/?$`, 'u');
const id = new RegExp(`^github\\.com/${owner}/${name}#${number}$`, 'u');

// The largest that GitHub takes in a question. One above it would spoil the question for all.
const largest = 2 ** 31 - 1;

const read = (form: RegExp, text: string): GithubPullRequest | undefined => {
  const found = form.exec(text)?.groups;
  if (!found || Number(found['number']) > largest) return undefined;
  return {
    owner: found['owner'] ?? '',
    name: found['name'] ?? '',
    number: Number(found['number']),
  };
};

// How the state of a session names a pull request: `github.com/team/web#12`.
export const pullRequestId = {
  // Of the address that an agent says it published. Nothing for one of another host.
  of: (address: string): string | undefined => {
    const found = read(link, address);
    return found && `github.com/${found.owner}/${found.name}#${String(found.number)}`;
  },
  parts: (text: string): GithubPullRequest | undefined => read(id, text),
  // GitHub makes no difference between large and small letters.
  isSame: (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase(),
};
