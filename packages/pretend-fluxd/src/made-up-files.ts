import type { FolderFile } from '@flux/protocol';
import { folderFiles } from '@flux/protocol';

export interface MadeUpFile extends Pick<FolderFile, 'type' | 'size'> {
  path: string;
  content?: Uint8Array;
}

const { limits } = folderFiles;

const text = (path: string, content: string): MadeUpFile => {
  const bytes = new TextEncoder().encode(content);
  return { path, type: 'file', size: bytes.length, content: bytes };
};

const bytes = (path: string, content: Uint8Array): MadeUpFile => ({
  path,
  type: 'file',
  size: content.length,
  content,
});

const markdown = `# Lantern

Adds up what a report costs. See [the plan](docs/plan.md).

| Part  | Rounds      |
| ----- | ----------- |
| line  | never       |
| total | at the end  |

- [x] Totals are right
- [ ] <b>Exports</b> open in the browser

![A picture from elsewhere](https://example.invalid/seen.png)
`;

// Whoever shows these as what they say they are has run something.
const page = `<!doctype html>
<title>A report</title>
<h1 onclick="alert(1)">Totals</h1>
<script>document.title = 'It ran';</script>
<img src="https://example.invalid/seen.png">
`;
const drawing = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" onload="alert(1)">
  <circle cx="4" cy="4" r="3" fill="teal"/>
</svg>
`;

// One pixel.
const picture = Uint8Array.of(
  137,
  80,
  78,
  71,
  13,
  10,
  26,
  10,
  0,
  0,
  0,
  13,
  73,
  72,
  68,
  82,
  0,
  0,
  0,
  1,
  0,
  0,
  0,
  1,
  8,
  6,
  0,
  0,
  0,
  31,
  21,
  196,
  137,
  0,
  0,
  0,
  13,
  73,
  68,
  65,
  84,
  120,
  218,
  99,
  100,
  96,
  248,
  95,
  15,
  0,
  2,
  135,
  1,
  128,
  235,
  71,
  186,
  146,
  0,
  0,
  0,
  0,
  73,
  69,
  78,
  68,
  174,
  66,
  96,
  130,
);

const code = `import { round } from './round.ts';

const total = (lines: readonly number[]): number =>
  round(lines.reduce((sum, line) => sum + line, 0));

export default total;
`;

const line = (at: number): string => `${String(at).padStart(6, '0')} a line of a long report\n`;

// Of a repo: one of each kind that can be in a folder, and of all that is hard to show.
const repo: readonly MadeUpFile[] = [
  text('.gitignore', 'node_modules/\n'),
  text('README.md', markdown),
  text('package.json', '{ "name": "lantern", "private": true }\n'),
  text('empty.txt', ''),
  { path: 'today', type: 'link' },
  text('docs/plan.md', '# The plan\n\nRound once, at the end.\n'),
  text('docs/report.html', page),
  text('docs/drawing.svg', drawing),
  bytes('docs/totals.png', picture),
  text('src/total.ts', code),
  text(
    'src/reports/quarterly/a-folder-with-a-long-name/a file whose name is much too long for the screen of any phone.ts',
    code,
  ),
  // Several parts.
  text('odd/long.log', Array.from({ length: 20_000 }, (_, at) => line(at)).join('')),
  text('odd/one-line.json', `[${'0,'.repeat(100_000)}0]`),
  bytes(
    'odd/not-utf-8.txt',
    Uint8Array.of(99, 97, 102, 233, 32, 97, 117, 32, 108, 97, 105, 116, 10),
  ),
  bytes(String.raw`odd/caf\xE9.txt`, Uint8Array.of(99, 97, 102, 233, 10)),
  bytes(
    'odd/program.bin',
    Uint8Array.of(127, 69, 76, 70, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 0, 62, 0, 1, 0, 0, 0),
  ),
  { path: 'odd/pipe', type: 'other' },
  // Listed, and no longer there when it is opened.
  { path: 'odd/gone.txt', type: 'file', size: 12 },
  { path: 'odd/huge.iso', type: 'file', size: limits.file * 40 },
  ...Array.from({ length: limits.names + 1 }, (_, at) =>
    text(`odd/many/page-${String(at).padStart(5, '0')}.txt`, `Page ${String(at)}\n`),
  ),
];

// Of a session that is in no repo.
const plain: readonly MadeUpFile[] = [
  text('notes.md', '# Notes\n\nNothing decided yet.\n'),
  text('sums/march.csv', 'part,price\npaper,0.40\nink,0.40\n'),
];

export const madeUpFiles: { repo: typeof repo; plain: typeof plain } = { repo, plain };
