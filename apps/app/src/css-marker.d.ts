// The room beside a list for its numbers, for `styles/maths.css`.
export type Marker = string;

declare module 'react' {
  interface CSSProperties {
    '--marker'?: Marker;
  }
}
