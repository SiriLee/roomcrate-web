import { describe, expect, it } from 'vitest';

import {
  collectClipboardFiles,
  collectDroppedFiles,
} from './upload-files';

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

describe('collectClipboardFiles', () => {
  it('returns every pasted file item and ignores text items', () => {
    const image = new File(['image'], 'image.png', { type: 'image/png' });
    const document = droppedFile('notes.pdf');
    const dataTransfer = {
      items: [
        { kind: 'string', getAsFile: () => null },
        { kind: 'file', getAsFile: () => image },
        { kind: 'file', getAsFile: () => document },
      ],
      files: [image, document],
    } as unknown as DataTransfer;

    expect(collectClipboardFiles(dataTransfer)).toEqual([image, document]);
  });

  it('finds pasted images when files is empty but file items exist', () => {
    const image = new File(['image'], 'image.png', { type: 'image/png' });
    const dataTransfer = {
      items: [{ kind: 'file', getAsFile: () => image }],
      files: [],
    } as unknown as DataTransfer;

    expect(collectClipboardFiles(dataTransfer)).toEqual([image]);
  });

  it('falls back to dataTransfer.files when items have no usable file', () => {
    const only = droppedFile('fallback.pdf');
    const dataTransfer = {
      items: [{ kind: 'file', getAsFile: () => null }],
      files: [only],
    } as unknown as DataTransfer;

    expect(collectClipboardFiles(dataTransfer)).toEqual([only]);
  });

  it('returns no files for a text-only clipboard', () => {
    const dataTransfer = {
      items: [{ kind: 'string', getAsFile: () => null }],
      files: [],
    } as unknown as DataTransfer;

    expect(collectClipboardFiles(dataTransfer)).toEqual([]);
  });
});
