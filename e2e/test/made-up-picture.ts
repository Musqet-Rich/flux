import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

// Eight points wide and high, as in the captured `pictures.jsonl`.
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAD0lEQVR4nGNowAEYhpYEAILzYAGc7g8kAAAAAElFTkSuQmCC'; // secrets-allow: a made-up picture

// A picture of the person, and where it is.
export const madeUpPicture = async (folder: string): Promise<string> => {
  const path = join(folder, 'look.png');
  await writeFile(path, Buffer.from(png, 'base64'));
  return path;
};
