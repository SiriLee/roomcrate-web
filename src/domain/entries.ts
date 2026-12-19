import type { Entry, FileInfo } from './types';

const PREVIEWABLE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
]);

export type LocalMutation =
  | { kind: 'upsert-entry'; entry: Entry }
  | { kind: 'remove-entry'; entryId: string };

export function sortEntries(entries: Entry[]): Entry[] {
  return [...entries].sort((left, right) => left.seq - right.seq);
}

export function applyLocalMutation(
  entries: Entry[],
  mutation: LocalMutation,
): Entry[] {
  if (mutation.kind === 'remove-entry') {
    return entries.filter((entry) => entry.id !== mutation.entryId);
  }

  return sortEntries([
    ...entries.filter((entry) => entry.id !== mutation.entry.id),
    mutation.entry,
  ]);
}

export function applyMutations(
  entries: Entry[],
  mutations: LocalMutation[],
): Entry[] {
  return mutations.reduce(
    (current, mutation) => applyLocalMutation(current, mutation),
    [...entries],
  );
}

export function normalizeSenderLabel(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed === '' ? null : trimmed;
}

export function canPreviewInline(file: FileInfo): boolean {
  return file.previewable === true && PREVIEWABLE_IMAGE_MIMES.has(file.mime);
}
