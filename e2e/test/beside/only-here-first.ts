// For NODE_OPTIONS: whoever is started with it reaches nothing but this machine (`only-here.ts`).
export const onlyHereFirst = `--import=${new URL('../only-here.ts', import.meta.url).href}`;
