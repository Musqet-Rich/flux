const [kilo, mega] = [1024, 1_048_576];

// A size as a person says it, in the same units as the limits.
export const sizeText = (bytes: number): string => {
  if (bytes < kilo) return `${String(bytes)} bytes`;
  const [amount, unit] = bytes < mega - kilo / 2 ? [bytes / kilo, 'KB'] : [bytes / mega, 'MB'];
  return `${amount < 9.95 ? String(Number(amount.toFixed(1))) : amount.toFixed(0)} ${unit}`;
};
