// How the manifest of one image is written, and what it calls its parts. All of it goes together.
export interface ManifestForm {
  readonly manifest: string;
  readonly config: string;
  // Each kind of layer, and whether it is packed.
  readonly layers: ReadonlyMap<string, boolean>;
  // The spaces that it may be indented by.
  readonly indents: readonly number[];
}

const open = 'application/vnd.oci.image.';
const own = 'application/vnd.docker.';

// The form of the Open Container Initiative, and Docker's own. Not every Docker writes the same one.
// Its own has two spaces on GitHub's machines, for `docker save` and for `docker push`, and three
// where Docker makes the manifest only as it pushes.
export const manifestForms: readonly ManifestForm[] = [
  {
    manifest: `${open}manifest.v1+json`,
    config: `${open}config.v1+json`,
    layers: new Map([
      [`${open}layer.v1.tar`, false],
      [`${open}layer.v1.tar+gzip`, true],
    ]),
    indents: [0, 2],
  },
  {
    manifest: `${own}distribution.manifest.v2+json`,
    config: `${own}container.image.v1+json`,
    layers: new Map([[`${own}image.rootfs.diff.tar.gzip`, true]]),
    indents: [2, 3],
  },
];
