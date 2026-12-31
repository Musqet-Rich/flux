import type { BuildStamp } from '@flux/protocol';

// What `fluxd --version` says.
export const versionLine = ({ version, commit }: BuildStamp): string =>
  `fluxd ${version}, ${commit === null ? 'a development build' : `commit ${commit}`}`;
