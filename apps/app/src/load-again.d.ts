// What `scripts/load-again.ts` makes of a file. `again`: nothing the first time, and then another `?…` each
// time.
declare module 'again:*/make-maths.ts' {
  import type { makeMaths } from './maths/make-maths.ts';

  const load: (again: string) => Promise<{ makeMaths: typeof makeMaths }>;
  export default load;
}
