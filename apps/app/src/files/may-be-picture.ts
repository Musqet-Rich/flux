import type { ShownFile } from './file-parts.ts';

// Whether it is worth fetching to be shown at once. What it is, only its content says.
export const mayBePicture = ({ name, mime }: Pick<ShownFile, 'name' | 'mime'>): boolean =>
  typeof mime === 'string' && mime !== ''
    ? /^image\/(?:png|jpeg|gif|webp)$/u.test(mime)
    : /\.(?:png|jpe?g|gif|webp)$/iu.test(name);
