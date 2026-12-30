import type { MadeUpFile } from './made-up-files.ts';
import { madeUpFiles } from './made-up-files.ts';

const { repo, plain } = madeUpFiles;

const as = (path: string, from: string): MadeUpFile => {
  const file = [...repo, ...plain].find((one) => one.path === from);
  return { type: 'file', ...file, path };
};

// What is in the folder that the sessions of a made-up box share before any agent does something here:
// some of what agents gave the person, and what they left there without a word.
export const madeUpShared: readonly MadeUpFile[] = [
  as('README.md', 'README.md'),
  as('program.bin', 'odd/program.bin'),
  as('report.html', 'docs/report.html'),
  as('drawing.svg', 'docs/drawing.svg'),
  as('totals.png', 'docs/totals.png'),
  as('long.log', 'odd/long.log'),
  as('march/sums.csv', 'sums/march.csv'),
  { path: 'latest', type: 'link' },
];
