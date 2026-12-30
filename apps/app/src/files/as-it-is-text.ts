import type { Attached } from './attached-files.ts';

type Shown = Pick<Attached, 'name' | 'isAsItWas' | 'isMoving'>;

// Which they are, and how they go.
const about = (files: readonly Shown[]): { what: string; goes: string; them: string } => {
  const [first] = files;
  return files.length === 1 && first !== undefined
    ? { what: `“${first.name}”`, goes: 'it goes as the file it is', them: 'it' }
    : {
        what: `${String(files.length)} of these pictures`,
        goes: 'they go as the files they are',
        them: 'them',
      };
};

// Said of pictures out of which nothing was taken, before they are sent.
export const asItIsText = (files: readonly Shown[]): string | undefined => {
  const unread = files.filter(({ isAsItWas }) => isAsItWas === true);
  const moving = files.filter(({ isMoving }) => isMoving === true);
  const said: string[] = [];
  if (unread.length > 0) {
    const { what, goes, them } = about(unread);
    said.push(
      `This browser cannot read ${what}, so ${goes}, with all that the camera wrote into ${them}, such as the place.`,
    );
  }
  if (moving.length > 0) {
    const { what, goes, them } = about(moving);
    said.push(
      `So that ${what} can move, ${goes}, with all that is written in ${them}, such as the place if a camera made ${them}.`,
    );
  }
  return said.length === 0 ? undefined : said.join(' ');
};
