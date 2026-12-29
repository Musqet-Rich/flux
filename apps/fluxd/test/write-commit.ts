import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { deflateSync } from 'node:zlib';

// Writes one thing into a repo as git keeps it, and gives its name.
const write = (repo: string, type: string, content: Buffer): string => {
  const whole = Buffer.concat([Buffer.from(`${type} ${String(content.length)}\0`), content]);
  const name = createHash('sha1').update(whole).digest('hex');
  const file = join(repo, 'objects', name.slice(0, 2), name.slice(2));
  if (!existsSync(file)) {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, deflateSync(whole));
  }
  return name;
};

// A commit after this one with `text` as its message and in `file.txt`, its only file. Gives its
// name. No git runs: a person's `add`, `commit` and `push` start a dozen, and that is most of what
// a test took on a busy machine.
export const writeCommit = (repo: string, text: string, after: string | undefined): string => {
  const blob = write(repo, 'blob', Buffer.from(text));
  const entry = [Buffer.from('100644 file.txt\0'), Buffer.from(blob, 'hex')];
  const tree = write(repo, 'tree', Buffer.concat(entry));
  const parent = after === undefined ? '' : `parent ${after}\n`;
  const who = 'A Person <person@example.invalid> 1767225600 +0000';
  const about = `tree ${tree}\n${parent}author ${who}\ncommitter ${who}\n\n${text}\n`;
  return write(repo, 'commit', Buffer.from(about));
};
