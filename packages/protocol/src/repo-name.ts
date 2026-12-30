import { guards } from './guards.ts';

// How a repo is named on every box: host and path of its remote address, such as
// `example.com/team/web` (4-session-life, 2.1). All else is taken off, a password or token above
// all, so that none gets into a log.

export interface RepoAddress {
  // Over ssh it may be an alias, which only the box itself can replace.
  host: string;
  path: string;
  isSsh: boolean;
}

const longest = 1000;

const isShort = guards.isText(4096);
// Such a name goes into an address and a command line, so nothing in it may be read as an option,
// a user, a port or a step out of a folder.
const isShaped = guards.isMatch(
  /^(?:[a-z\d_][\w.-]*|\[[\da-f:.]+\])\/(?!-)(?:(?!\.{1,2}(?:\/|$))[^\s\p{C}/\\@:?#]+(?:\/(?!$)|$))+$/iu,
);

const withScheme =
  /^(?<scheme>https?|git|ssh|git\+ssh|ssh\+git):\/\/(?<authority>[^/]*)\/(?<path>.*)$/iu;
// As git and scp write it. One letter in front of the colon is a disk of Windows.
const withoutScheme = /^(?:[^/:@]*@)?(?<host>\[[^\]/@]+\]|[^/:@[\]]{2,}):(?!:|\/\/)(?<path>.*)$/u;

// An address that was encoded once more hides its user in the path.
const hidesUser = /%(?:40|3a)/iu;

const clean = (path: string): string =>
  path
    .replace(/[?#].*$/u, '')
    .split('/')
    .filter((part) => part !== '')
    .join('/')
    .replace(/(?:\/?\.git)$/iu, '');

const isName = (value: unknown): value is string =>
  isShaped(value) && value.length <= longest && !/\.git$/iu.test(value) && !hidesUser.test(value);

// There a repo is always an owner and a name. What follows is a page of it, such as `tree/main` or
// `pull/12`. Elsewhere groups can lie in each other, so nobody can tell.
const inTwoParts = 'github.com';

// The name for a host and a path. Nothing if they make none.
const write = ({ host, path }: Pick<RepoAddress, 'host' | 'path'>): string | undefined => {
  const at = host.toLowerCase();
  const name = `${at}/${at === inTwoParts ? path.split('/').slice(0, 2).join('/') : path}`;
  return isName(name) ? name : undefined;
};

const parts = (address: string): RepoAddress | undefined => {
  const { scheme, authority, path } = withScheme.exec(address)?.groups ?? {};
  if (scheme !== undefined && authority !== undefined && path !== undefined) {
    const host = authority.slice(authority.lastIndexOf('@') + 1).replace(/:\d*$/u, '');
    return { host, path: clean(path), isSsh: /ssh/iu.test(scheme) };
  }
  const { host, path: behind } = withoutScheme.exec(address)?.groups ?? {};
  if (host === undefined || behind === undefined) return undefined;
  return { host, path: clean(behind), isSsh: true };
};

// What a remote address says, without its user, password, port and the rest. Nothing for a path on
// the box, or what is no address.
const read = (address: string): RepoAddress | undefined => {
  if (!isShort(address)) return undefined;
  const found = parts(address);
  return found !== undefined && write(found) !== undefined ? found : undefined;
};

// Two boxes may write one repo with other capitals.
const isSame = (one: string, other: string): boolean => one.toLowerCase() === other.toLowerCase();

export const repoName: {
  isName: typeof isName;
  read: typeof read;
  write: typeof write;
  isSame: typeof isSame;
} = { isName, read, write, isSame };
