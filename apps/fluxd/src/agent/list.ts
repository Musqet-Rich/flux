// As `record`, for lists: what is not one reads as an empty one.
export const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : []);
