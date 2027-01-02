const plain = 'fluxd remove';

export const removeWords = {
  // What is typed for it.
  typed: (isWithData: boolean): string => (isWithData ? `${plain} --with-data` : plain),
} as const;
