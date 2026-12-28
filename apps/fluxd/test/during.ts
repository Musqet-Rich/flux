import { vi } from 'vitest';

// Does something at the moment that something is next sealed or compared with a key.
export const during = (step: 'encrypt' | 'verify', act: () => void): void => {
  const real = crypto.subtle[step].bind(crypto.subtle) as (...given: unknown[]) => Promise<never>;
  vi.spyOn(crypto.subtle, step).mockImplementationOnce((...given: unknown[]) => {
    act();
    return real(...given);
  });
};
