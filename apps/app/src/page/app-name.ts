// What the app calls itself. A candidate says that it is one, as it can be beside a release on the same home
// screen (ADR 0069).
export const appName = (version: string): 'Flux' | 'Flux RC' =>
  /-rc\.\d+$/u.test(version) ? 'Flux RC' : 'Flux';
