// What stops a build, in a sentence for whoever started it.
export class BuildError extends Error {
  override name = 'BuildError';
}
