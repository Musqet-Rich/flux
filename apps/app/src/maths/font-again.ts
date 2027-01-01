const family = 'Flux Maths';
const pause = 3000;

const isOurs = (face: FontFace): boolean => face.family.replaceAll(/["']/gu, '') === family;

// Asks once more for our font, for the next formula after it could not be had: a browser does not do that by
// itself. Under another address, one at a time, and each after a pause. `fontsOf`: gives those of the page,
// if it can say.
export const fontAgain = (
  fontsOf: () => FontFaceSet | undefined,
  address: string,
): (() => void) => {
  let tries = 0;
  let isPausing = false;
  let last: FontFace | undefined;
  return () => {
    const fonts = fontsOf();
    if (fonts === undefined || isPausing) return;
    const faces = Array.from(fonts).filter((face) => isOurs(face));
    if (faces.length === 0 || faces.some(({ status }) => status !== 'error')) return;
    isPausing = true;
    setTimeout(() => {
      isPausing = false;
      tries += 1;
      if (last !== undefined) fonts.delete(last);
      last = new FontFace(family, `url(${address}?again=${String(tries)})`, { display: 'swap' });
      fonts.add(last);
    }, pause);
  };
};
