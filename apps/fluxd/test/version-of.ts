import { fluxdAt } from './fluxd-program.ts';
import { tempFolder } from './temp-folder.ts';

// What the fluxd in this file says that it is, as its hello has it.
export const versionOf = async (program: string): Promise<string> => {
  const [home, folder] = [await tempFolder(), await tempFolder()];
  const { out } = await fluxdAt(program).run(home, folder, '--version').ended;
  const [, version] = /^fluxd ([^\s,]+)/u.exec(out) ?? [];
  if (version === undefined) throw new TypeError(`no version: ${out}`);
  return version;
};
