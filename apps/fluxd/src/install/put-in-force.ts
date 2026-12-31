import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ReleaseManifest } from '../release/read-manifest.ts';
import { inForce } from '../service/in-force.ts';
import { switchVersion } from '../update/switch-version.ts';
import { isThere } from './is-there.ts';
import { isWhole } from './is-whole.ts';
import type { Places } from './places-in.ts';

// For who has the lock: from here on this version is the one that starts. The one to go back to is the last
// that is whole, as `fluxd update --back` goes to no other. If this version is in force already nothing is
// changed, so a damaged one can still be named there, and the way back then says so.
export const putInForce = (
  { program, versions, inForce: file }: Places,
  { version, node }: Pick<ReleaseManifest, 'version' | 'node'>,
  keys: readonly string[],
): void => {
  const text = isThere(file) ? readFileSync(file, 'utf8') : '';
  const { current, before } = inForce.read(text);
  if (current?.version === version) return;
  const back = [current, before].find(
    (one) =>
      one !== undefined &&
      one.version !== version &&
      isWhole(join(versions, one.version), one.version, keys),
  );
  // Of a text that does not even say what is in force, no line that is not known here is kept.
  const next = { current: { version, node }, before: back, highest: version };
  switchVersion.write(program, inForce.change(current === undefined ? '' : text, next));
};
