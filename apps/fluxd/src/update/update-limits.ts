// How much is taken from outside for an update, and how long it may last. What a release itself may
// weigh is in `release-limits.ts`.
export interface UpdateLimits {
  // One page of the list, in bytes. Each release brings its notes with it.
  readonly page: number;
  readonly perPage: number;
  readonly pages: number;
  // At how many it looks, of those that this box could take. Nobody has signed the list.
  readonly looks: number;
  // In milliseconds, each from the question to the last byte: a page or a manifest, and a file.
  readonly small: number;
  readonly file: number;
  // All of finding one, and all of loading one.
  readonly find: number;
  readonly load: number;
  // How long the starter may look for a Node, which it asks each that it finds.
  readonly starter: number;
  // How long a new version may take to say which one it is.
  readonly trial: number;
}

export const updateLimits: UpdateLimits = {
  page: 8_388_608,
  perPage: 50,
  pages: 20,
  looks: 20,
  small: 30_000,
  file: 300_000,
  find: 120_000,
  load: 900_000,
  starter: 20_000,
  trial: 30_000,
};
