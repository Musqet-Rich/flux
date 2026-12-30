import type { FrameError } from '@flux/protocol';

import { RepoError } from '../repos/repo-error.ts';
import { refusal as no } from './refusal.ts';

// For a RepoError, whose text is only what Flux says itself, with nothing of the repo in it.
export const whyRefused = (error: unknown): { error: FrameError } => {
  if (error instanceof RepoError) return no(error.code, error.message);
  throw error;
};
