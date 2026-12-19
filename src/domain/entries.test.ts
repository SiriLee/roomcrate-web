import { describe, expect, it } from 'vitest';

import type {
  Entry,
  FileInfo,
  TextEntry,
} from './types';
import {
  applyLocalMutation,
  applyMutations,
  canPreviewInline,
  normalizeSenderLabel,
  sortEntries,
} from './entries';

function textEntry(id: string, seq: number, text = `text-${id}`): TextEntry {
  return {
    id,
    seq,
    kind: 'text',
    createdAt: '2026-12-18T03:00:00Z',
    senderLabel: null,
    sourceIp: '192.168.1.10',
    text,
  };
}

function fileInfo(overrides: Partial<FileInfo> = {}): FileInfo {
  return {
    name: 'photo.png',
    size: 10,
    mime: 'image/png',
    previewable: true,
    url: '/api/v1/files/e_file',
    ...overrides,
  };
}

describe('sortEntries', () => {
  it('sorts a copy by ascending seq without mutating the caller array', () => {
    const input = [
      textEntry('e_three', 3),
      textEntry('e_one', 1),
      textEntry('e_two', 2),
    ];
    const originalOrder = input.map((entry) => entry.id);

    const result = sortEntries(input);

    expect(result.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    expect(result).not.toBe(input);
    expect(input.map((entry) => entry.id)).toEqual(originalOrder);
  });
});

describe('applyLocalMutation', () => {
  it('replaces a same-id entry and keeps server sequence order', () => {
    const original: Entry[] = [
      textEntry('e_first', 1),
      textEntry('e_second', 2, 'old'),
      textEntry('e_third', 3),
    ];
    const replacement = textEntry('e_second', 2, 'new');

    const result = applyLocalMutation(original, {
      kind: 'upsert-entry',
      entry: replacement,
    });

    expect(result.map((entry) => entry.id)).toEqual([
      'e_first',
      'e_second',
      'e_third',
    ]);
    expect(result[1]).toEqual(replacement);
    expect((original[1] as TextEntry).text).toBe('old');
  });

  it('inserts a new entry at its server seq position', () => {
    const original = [textEntry('e_first', 1), textEntry('e_third', 3)];

    const result = applyLocalMutation(original, {
      kind: 'upsert-entry',
      entry: textEntry('e_second', 2),
    });

    expect(result.map((entry) => entry.seq)).toEqual([1, 2, 3]);
    expect(original.map((entry) => entry.seq)).toEqual([1, 3]);
  });

  it('removes an existing id and accepts a missing id', () => {
    const original = [textEntry('e_first', 1), textEntry('e_second', 2)];

    const removed = applyLocalMutation(original, {
      kind: 'remove-entry',
      entryId: 'e_first',
    });
    const missing = applyLocalMutation(original, {
      kind: 'remove-entry',
      entryId: 'e_missing',
    });

    expect(removed.map((entry) => entry.id)).toEqual(['e_second']);
    expect(missing.map((entry) => entry.id)).toEqual(['e_first', 'e_second']);
    expect(original).toHaveLength(2);
  });
});

describe('applyMutations', () => {
  it('replays add-then-remove in order', () => {
    const result = applyMutations([textEntry('e_first', 1)], [
      { kind: 'upsert-entry', entry: textEntry('e_second', 2) },
      { kind: 'remove-entry', entryId: 'e_second' },
    ]);

    expect(result.map((entry) => entry.id)).toEqual(['e_first']);
  });

  it('keeps a newer version when an id is removed and upserted again', () => {
    const oldEntry = textEntry('e_one', 1, 'old');
    const newEntry = textEntry('e_one', 1, 'new');

    const result = applyMutations([oldEntry], [
      { kind: 'remove-entry', entryId: 'e_one' },
      { kind: 'upsert-entry', entry: newEntry },
    ]);

    expect(result).toEqual([newEntry]);
  });

  it('does not mutate the base array when there are no mutations', () => {
    const base = [textEntry('e_one', 1)];

    const result = applyMutations(base, []);

    expect(result).toEqual(base);
    expect(result).not.toBe(base);
  });
});

describe('normalizeSenderLabel', () => {
  it('trims surrounding whitespace and turns blank input into null', () => {
    expect(normalizeSenderLabel('  Alice  ')).toBe('Alice');
    expect(normalizeSenderLabel(' \t\n ')).toBeNull();
  });

  it('preserves internal characters and does not enforce server limits', () => {
    expect(normalizeSenderLabel(' a\nb ')).toBe('a\nb');
    expect(normalizeSenderLabel('a\u0001b')).toBe('a\u0001b');

    const longLabel = 'x'.repeat(40);
    expect(normalizeSenderLabel(longLabel)).toBe(longLabel);
  });
});

describe('canPreviewInline', () => {
  it.each([
    'image/jpeg',
    'image/png',
    'image/gif',
    'image/webp',
  ])('allows only sniffed bitmap MIME %s when previewable is true', (mime) => {
    expect(canPreviewInline(fileInfo({ mime, previewable: true }))).toBe(true);
  });

  it.each([
    fileInfo({ previewable: true, mime: 'image/svg+xml' }),
    fileInfo({ previewable: true, mime: 'text/html' }),
    fileInfo({ previewable: true, mime: 'application/octet-stream' }),
    fileInfo({ previewable: true, mime: 'IMAGE/PNG' }),
    fileInfo({ previewable: false, mime: 'image/png' }),
    fileInfo({ previewable: false, name: 'fake.png', mime: 'image/png' }),
  ])('rejects non-whitelisted or inconsistent metadata %#', (file) => {
    expect(canPreviewInline(file)).toBe(false);
  });
});
