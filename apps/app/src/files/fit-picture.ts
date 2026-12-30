// The side to which the model makes a larger picture smaller by itself, so nothing is lost
// (platform.claude.com, vision).
const longestSide = 2576;
// Below what a box shows the agent as a picture (4-session-life, 3.2).
const mostBytes = 3_750_000;
const quality = 0.9;

const drawn = (picture: ImageBitmap): HTMLCanvasElement | undefined => {
  const scale = Math.min(1, longestSide / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const pen = canvas.getContext('2d');
  if (!pen) return undefined;
  pen.imageSmoothingQuality = 'high';
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return canvas;
};

const written = (canvas: HTMLCanvasElement, type: string): Promise<Blob | null> => {
  const { promise, resolve } = Promise.withResolvers<Blob | null>();
  canvas.toBlob(resolve, type, quality);
  return promise;
};

const isSeeThrough = (canvas: HTMLCanvasElement): boolean => {
  const pixels = canvas.getContext('2d')?.getImageData(0, 0, canvas.width, canvas.height).data;
  if (!pixels) return false;
  for (let at = 3; at < pixels.length; at += 4) if (pixels[at] !== 255) return true;
  return false;
};

// A picture as it is sent: turned the right way up, no larger than the model sees it, and drawn anew,
// so that nothing the camera wrote into it goes along, such as the place. PNG for a screenshot and for
// what is see-through, as JPEG blurs the one and loses the other, and else JPEG. Nothing if this
// browser cannot read it.
export const fitPicture = async (file: Blob, isPng: boolean): Promise<Blob | undefined> => {
  let picture: ImageBitmap;
  try {
    picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return undefined;
  }
  try {
    const canvas = drawn(picture);
    if (!canvas) return undefined;
    const mustBePng = isSeeThrough(canvas);
    const png = isPng || mustBePng ? await written(canvas, 'image/png') : null;
    if (png && (mustBePng || png.size <= mostBytes)) return png;
    return (await written(canvas, 'image/jpeg')) ?? undefined;
  } finally {
    picture.close();
  }
};
