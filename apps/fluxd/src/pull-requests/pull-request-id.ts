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
// What people copy out of a browser can lead to a part of its page.
const page = new RegExp(`^https://github\\.com/${owner}/${name}/pull/${number}(?:[/?#].*)?$`, 'u');
const short = new RegExp(`^(?:github\\.com/)?${owner}/${name}#${number}$`, 'u');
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

const idOf = (found: GithubPullRequest | undefined): string | undefined =>
  found && `github.com/${found.owner}/${found.name}#${String(found.number)}`;

// How the state of a session names a pull request: `github.com/team/web#12`.
export const pullRequestId = {
  // Of the address that an agent says it published. Nothing for one of another host.
  of: (address: string): string | undefined => idOf(read(link, address)),
  // Of what an agent calls it: its address, `team/web#12`, or its number alone in the repo of this name.
  named: (text: string, repo: string | undefined): string | undefined =>
    idOf(
      read(page, text) ??
        read(short, text) ??
        read(short, `${repo ?? ''}#${text.replace(/^#/u, '')}`),
    ),
  parts: (text: string): GithubPullRequest | undefined => read(id, text),
  // GitHub makes no difference between large and small letters.
  isSame: (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase(),
};
