import { fileURLToPath } from 'node:url';

// Where the stand-in for the installed program is.
export const fakeProgram = fileURLToPath(new URL('fake-claude.ts', import.meta.url));
