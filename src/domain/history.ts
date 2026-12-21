import type { Entry } from './types';

// Explicitly allow only the fields meant to leave the room.
export function formatHistory(entries: Entry[]): string {
  return JSON.stringify(entries.map(entry => ({
    time: entry.createdAt,
    sender: entry.senderLabel,
    kind: entry.kind,
    ...(entry.kind === 'text'
      ? { text: entry.text }
      : { name: entry.file.name, bytes: entry.file.size }),
  })), null, 2);
}
