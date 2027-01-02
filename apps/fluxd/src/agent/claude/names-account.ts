import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { errorCode } from '../../error-code.ts';
import { parseJson } from '../parse-json.ts';
import { record } from '../record.ts';
import type { SignInPlace } from '../agent.ts';

// Whether Claude still has an account written down for this folder. Signing out takes it away. Only
// that leaves here, and nothing of what the file says. Yes if the file cannot be read, as when Claude
// writes it at this moment.
export const namesAccount = async ({
  env,
  accountFolder,
}: Pick<SignInPlace, 'env' | 'accountFolder'>): Promise<boolean> => {
  const folder = accountFolder ?? env['HOME'];
  if (folder === undefined) return true;
  try {
    const text = await readFile(join(folder, '.claude.json'), 'utf8');
    const read = parseJson(text);
    return read === undefined || Object.keys(record(record(read)['oauthAccount'])).length > 0;
  } catch (error) {
    return errorCode(error) !== 'ENOENT';
  }
};
