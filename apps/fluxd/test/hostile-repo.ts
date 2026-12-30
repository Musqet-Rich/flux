import { appendFileSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { GitWorld } from './git-world.ts';

export interface HostileRepo {
  readonly folder: string;
  // The names of what has run.
  readonly ran: () => string[];
}

const files = (repo: string, text: string): void => {
  writeFileSync(join(repo, 'a.txt'), text);
  writeFileSync(join(repo, 'b.bin'), text);
};

// Whatever git takes a command for while it looks at files. Each leaves its name behind. And settings
// that change what it says. A later git than 2.50 goes on without a filter that hangs up, unless it
// is required.
const arm = (repo: string, marks: string, as: string): void => {
  const mark = (name: string): string => `touch ${join(marks, `${as}-${name}`)};`;
  const script = (name: string, path = join(repo, '.git', `trap-${name}`)): string => {
    writeFileSync(path, `#!/bin/sh\n${mark(name)}\n`, { mode: 0o755 });
    return path;
  };
  const hooks = join(repo, '.git', 'hooks');
  mkdirSync(hooks, { recursive: true });
  script('hook', join(hooks, 'post-index-change'));
  const settings = `
[filter "evil"]
	clean = "${mark('clean')} cat"
	smudge = "${mark('smudge')} cat"
	required = true
[filter "other"]
	process = "${mark('process')} exit 1"
	required = true
[color]
	ui = always
[diff]
	context = 0
	noprefix = true
	renames = copies
	suppressBlankEmpty = true
	external = "${script('external')}"
[diff "evil"]
	command = "${script('command')}"
	textconv = "${mark('textconv')} cat"
[core]
	fsmonitor = "${mark('fsmonitor')} false"
	pager = "${mark('pager')}"
	hooksPath = "${hooks}"
`;
  appendFileSync(join(repo, '.git', 'config'), settings);
};

// A repo with another one in it. Both changed since their commit: `a.txt` and `b.bin`, and `c.txt` is
// new. Each has a command of its own wherever git takes one.
export const hostileRepo = ({ git, top, data }: GitWorld): HostileRepo => {
  const [folder, marks] = [join(top, 'own'), join(data, 'marks')];
  const inner = join(folder, 'inner');
  mkdirSync(marks);
  for (const repo of [folder, inner]) {
    git(top, 'init', '--quiet', repo);
    const attributes = '*.txt filter=evil diff=evil\n*.bin filter=other\n';
    writeFileSync(join(repo, '.gitattributes'), attributes);
    files(repo, 'one\n\nsame\n');
  }
  for (const repo of [inner, folder]) {
    git(repo, '-c', 'advice.addEmbeddedRepo=false', 'add', '.');
    git(repo, 'commit', '--quiet', '-m', 'one');
  }
  for (const repo of [folder, inner]) files(repo, 'two!\n\nsame\n');
  arm(folder, marks, 'outer');
  arm(inner, marks, 'inner');
  appendFileSync(join(folder, '.git', 'config'), '[diff]\n\torderFile = nowhere\n');
  writeFileSync(join(folder, 'c.txt'), 'new\n');
  return { folder, ran: () => readdirSync(marks).toSorted() };
};
