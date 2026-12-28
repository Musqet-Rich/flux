// What a waiting message costs in memory besides its bytes: the objects around it. Measured at up
// to 1 KB in `ws` and Node. Without it a million messages of one byte would count as 1 MB.
const overhead = 1024;

export const frameCost = (bytes: number): number => bytes + overhead;
