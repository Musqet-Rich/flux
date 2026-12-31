import { BuildError } from '../build-error.ts';
import { NoAnswer } from './no-answer.ts';

// Gives the full name, with the digest, of the image that has the tag, or of the one with this
// digest, once it was found to be of the build here.
type FindImage = (digest?: string) => Promise<string>;

// Why the image that has the tag now is another one, or nothing if it is this one.
const whyMoved = async (find: FindImage, named: string): Promise<string | undefined> => {
  try {
    const now = await find();
    return now === named ? undefined : `It is at ${now} now, which is of the same build.`;
  } catch (error) {
    if (!(error instanceof BuildError) || error instanceof NoAnswer) throw error;
    return `What it is at now is not good: ${error.message}`;
  }
};

// Looks at the relay's image once the release is public. What counts is the one that the notes name:
// it stops if that one is not of the build here. If only the tag is at another one, the release is
// good, and that is given as something to say.
export const comparePublicImage = async (
  find: FindImage,
  named: string,
): Promise<string | undefined> => {
  const why = await whyMoved(find, named);
  if (why === undefined) return undefined;
  const found = await find(named.slice(named.indexOf('@') + 1));
  if (found !== named) throw new BuildError(`The notes name ${named}, and not ${found}.`);
  return (
    `The tag of the relay's image was moved after the release was made. ${why}\n` +
    `The release is good all the same. Take only the image that its notes name:\n  ${named}`
  );
};
