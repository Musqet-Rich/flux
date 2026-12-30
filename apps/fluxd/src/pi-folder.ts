import { join } from 'node:path';

// Where the histories of Flux's sessions with Pi are, in the data folder.
export const piFolder = (folder: string): string => join(folder, 'pi');
