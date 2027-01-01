import { createContext } from 'react';

// Copies a text, and says at `at` what came of it.
export type Copy = (text: string | (() => Promise<string>), at: Element) => Promise<void>;

// Missing where nothing says it, and then nothing there can be pressed to copy it.
export const copyContext = createContext<Copy | undefined>(undefined);
