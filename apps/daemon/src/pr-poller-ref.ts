// Which pull request the poller watches (ADR 0045): a GitHub repository and a PR number. Owner and
// name are held to the characters GitHub allows, so the query builder can put them in a GraphQL
// string literal without escaping anything.

export interface PrRef {
  owner: string;
  name: string;
  number: number;
}

// GraphQL's Int is 32-bit: a larger number would fail the whole batched query.
const maxNumber = 2 ** 31 - 1;

const ownerPattern = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/u;
const namePattern = /^[A-Za-z0-9._-]{1,100}$/u;

const make = (owner: string, name: string, number: number): PrRef | null =>
  ownerPattern.test(owner) &&
  namePattern.test(name) &&
  name !== '.' &&
  name !== '..' &&
  Number.isInteger(number) &&
  number > 0 &&
  number <= maxNumber
    ? { owner, name, number }
    : null;

// `owner/name`, or a github.com URL of the repository or of one of its pull requests (whose
// number then wins over `number`). Anything else is null.
const parse = (repo: string, number: number): PrRef | null => {
  const url = /^https:\/\/github\.com\/([^/]+)\/([^/]+?)(?:\.git)?(?:\/pull\/(\d+))?\/?$/u.exec(
    repo.trim(),
  );
  if (url !== null) {
    const [, owner = '', name = '', pr] = url;
    return make(owner, name, pr === undefined ? number : Number(pr));
  }
  const [owner = '', name = '', ...rest] = repo.trim().split('/');
  return rest.length === 0 ? make(owner, name, number) : null;
};

// A `pr.published` payload: `repo` is `owner/name` and `identifier` the number, both empty when
// the URL was not a GitHub pull request (protocol.md § 5).
const fromPublished = (payload: { repo: string; identifier: string }): PrRef | null =>
  /^\d+$/u.test(payload.identifier) ? parse(payload.repo, Number(payload.identifier)) : null;

const key = (ref: PrRef): string => `${ref.owner}/${ref.name}#${ref.number}`.toLowerCase();

const repoOf = (ref: PrRef): string => `${ref.owner}/${ref.name}`;

export const prPollerRef = { parse, fromPublished, key, repoOf };
