import type { Attached } from './attached-files.ts';

// Said of pictures that go with all that the camera wrote into them, before they are sent.
export const asItIsText = (
  files: readonly Pick<Attached, 'name' | 'isAsItWas'>[],
): string | undefined => {
  const all = files.filter(({ isAsItWas }) => isAsItWas === true);
  const [first] = all;
  if (first === undefined) return undefined;
  const [what, goes, them] =
    all.length === 1
      ? [`“${first.name}”`, 'it goes as the file it is', 'it']
      : [`${String(all.length)} of these pictures`, 'they go as the files they are', 'them'];
  return `This browser cannot read ${what}, so ${goes}, with all that the camera wrote into ${them}, such as the place.`;
};
