import type { ManagedPlaces } from './managed-places.ts';

// What is the same for every session on this box.
export interface Box {
  // Random, kept by this box and never shared. See `describeAddress`.
  readonly key: Uint8Array;
  readonly managed: ManagedPlaces;
}
