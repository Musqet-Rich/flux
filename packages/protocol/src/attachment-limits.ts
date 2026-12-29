// Files that come with a message (2-messages-versions, 2.4). Sizes in bytes of the file itself. A box
// says by the feature `name` that it takes any. A later one may take more, so these are no part of
// what makes a message well formed: the box that lacks room for one says so.
export const attachmentLimits: {
  readonly name: string;
  readonly part: number;
  readonly file: number;
  readonly message: number;
  readonly files: number;
  readonly waiting: number;
} = {
  name: 'attachments',
  // Of one `attachment.put`. As base64url it stays below the 256 KB of a part.
  part: 180_000,
  // The two of V2.
  file: 20 * 1_048_576,
  message: 50 * 1_048_576,
  // With one message.
  files: 20,
  // Of one app, all that no agent has been given yet: four messages of the largest size.
  waiting: 200 * 1_048_576,
};
