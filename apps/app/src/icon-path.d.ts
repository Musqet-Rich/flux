// What `scripts/icon-path.ts` makes of a drawing.
declare module '*.svg?path' {
  const path: string;
  export default path;
}
