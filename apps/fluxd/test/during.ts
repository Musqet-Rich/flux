import { vi } from 'vitest';

// Does something at the moment that something is next sealed, compared with a key or hashed, and lets that
// wait until it is done.
export const during = (
  step: 'encrypt' | 'verify' | 'digest',
  act: () => void | Promise<void>,
): void => {
  const real = crypto.subtle[step].bind(crypto.subtle) as (...given: unknown[]) => Promise<never>;
  vi.spyOn(crypto.subtle, step).mockImplementationOnce(async (...given: unknown[]) => {
    await act();
    return real(...given);
  });
};
