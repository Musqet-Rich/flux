import manifest from '../package.json' with { type: 'json' };

// Of fluxd. The build puts it into the file it makes.
export const version: string = manifest.version;
