import type { Repo } from '@flux/protocol';
import { repoName } from '@flux/protocol';
import { isAbsolute } from 'node:path';

const longest = 4096;

// The repo that an agent means by an address, a name such as `example.com/team/web` or a full folder.
// An address can have a password in it, and only the name goes on from here. Nothing for anything else.
export const repoGiven = (box: string, given: string): Repo | undefined => {
  const text = given.trim();
  if (isAbsolute(text)) {
    return text.length > longest ? undefined : { box, folder: text, remote: null };
  }
  // A name is one without its beginning, and may be that of a page of the repo.
  const address = repoName.read(repoName.isName(text) ? `https://${text}` : text);
  const remote = address && repoName.write(address);
  return remote === undefined ? undefined : { remote, box: null, folder: null };
};
