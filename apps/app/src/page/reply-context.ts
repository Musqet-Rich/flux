import type { Reply } from '@flux/protocol';
import { createContext } from 'react';

// Has the next message answer this one. Missing where that cannot be.
export const replyContext = createContext<((to: Reply) => void) | undefined>(undefined);
