import { quoted } from '../install/quoted.ts';
import { oddSigns } from './odd-signs.ts';

// A path for a line that a person types or copies. Nothing if there is something in it that could not be seen
// there, or would end the line: then only the path is shown, and no line.
export const typedPath = (path: string): string | undefined =>
  oddSigns.shown(path) === path ? quoted(path) : undefined;
