// Whether what is dragged over the page is files, and not some text or a row of a list.
export const holdsFiles = ({ dataTransfer }: DragEvent): boolean =>
  dataTransfer?.types.includes('Files') === true;
