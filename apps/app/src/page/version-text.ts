import type { BuildStamp } from '@flux/protocol';

// Which build of the app this is, for people.
export const versionText = ({ version, commit }: BuildStamp): string =>
  commit === null
    ? `This app is Flux ${version}, a development build.`
    : `This app is Flux ${version}, made from commit ${commit.slice(0, 7)}.`;
