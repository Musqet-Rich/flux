// Where the releases of fluxd are, as addresses to which the rest is added.
export interface ReleaseSource {
  // Answers with the published ones, page by page.
  readonly list: string;
  // Has a folder for each tag, with the files of that release.
  readonly files: string;
}

// The only one. No variable, setting or file leads elsewhere, only a test gives its own, through code.
// And whatever comes from there counts only with a good signature (ADR 0069).
export const releaseSource: ReleaseSource = {
  list: 'https://api.github.com/repos/Musqet-Rich/flux/releases',
  files: 'https://github.com/Musqet-Rich/flux/releases/download',
};
