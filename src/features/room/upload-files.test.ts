import { describe, expect, it } from 'vitest';

import { collectDroppedFiles } from './upload-files';

function droppedFile(name: string): File {
  return new File([name], name);
}

describe('collectDroppedFiles', () => {
  it('returns native files from ordinary items and skips directory entries', () => {
    const first = droppedFile('first.txt');
    const second = droppedFile('second.png');
    const directory = droppedFile('ignored-as-directory');
    const dataTransfer = {
      items: [
        {
          kind: 'file',
          getAsFile: () => first,
          webkitGetAsEntry: () => ({ isDirectory: false }),
        },
        {
          kind: 'file',
          getAsFile: () => directory,
          webkitGetAsEntry: () => ({ isDirectory: true }),
        },
        {
          kind: 'file',
          getAsFile: () => second,
          webkitGetAsEntry: () => ({ isDirectory: false }),
        },
      ],
      files: [first, directory, second],
    } as unknown as DataTransfer;

    expect(collectDroppedFiles(dataTransfer)).toEqual([first, second]);
  });

  it('falls back to dataTransfer.files when items do not support webkitGetAsEntry', () => {
    const first = droppedFile('first.txt');
    const second = droppedFile('second.txt');
    const dataTransfer = {
      items: [
        {
          kind: 'file',
          getAsFile: () => first,
        },
      ],
      files: [first, second],
    } as unknown as DataTransfer;

    expect(collectDroppedFiles(dataTransfer)).toEqual([first, second]);
  });

  it('falls back to dataTransfer.files when items are empty', () => {
    const only = droppedFile('only.pdf');
    const dataTransfer = {
      items: [],
      files: [only],
    } as unknown as DataTransfer;

    expect(collectDroppedFiles(dataTransfer)).toEqual([only]);
  });
});
