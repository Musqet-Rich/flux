import { dataFolder } from '../data-folder.ts';
import { outputFile } from './output-file.ts';

// One thing that is wrong can hold a lot.
const longest = 50_000;

// Prints what is wrong. For the service it is kept in a file, which gets no larger than it may.
export const printTrouble = (text: string, isService: boolean): void => {
  const cut = text.slice(0, longest);
  if (isService) outputFile.makeRoom(() => dataFolder(process.env), Buffer.byteLength(cut) + 1);
  console.error(cut);
};
