import { isContractFileUrl } from '../app-config';
import type {
  CreatedRoom,
  Entry,
  FileEntry,
  FileInfo,
  RoomSnapshot,
  RoomTimes,
  TextEntry,
} from '../domain/types';

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function recordAt(value: unknown, label: string): JsonRecord {
  if (!isRecord(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value;
}

function stringAt(record: JsonRecord, key: string): string {
  const value = record[key];
  if (typeof value !== 'string') {
    throw new Error(`${key} must be a string`);
  }
  return value;
}

function nullableStringAt(record: JsonRecord, key: string): string | null {
  const value = record[key];
  if (value === null || typeof value === 'string') {
    return value;
  }
  throw new Error(`${key} must be a string or null`);
}

function integerAt(
  record: JsonRecord,
  key: string,
  minimum: number,
): number {
  const value = record[key];
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < minimum
  ) {
    throw new Error(`${key} must be an integer >= ${minimum}`);
  }
  return value;
}

function booleanAt(record: JsonRecord, key: string): boolean {
  const value = record[key];
  if (typeof value !== 'boolean') {
    throw new Error(`${key} must be a boolean`);
  }
  return value;
}

function parseRoomTimes(value: unknown): RoomTimes {
  const record = recordAt(value, 'room');
  return {
    createdAt: stringAt(record, 'created_at'),
    expiresAt: stringAt(record, 'expires_at'),
    ...(record.sender_profiles === true && { senderProfiles: true }),
  };
}

function parseFileInfo(value: unknown): FileInfo {
  const record = recordAt(value, 'file');
  const url = stringAt(record, 'url');
  if (!isContractFileUrl(url)) {
    throw new Error('file.url must be a contract-relative file path');
  }
  return {
    name: stringAt(record, 'name'),
    size: integerAt(record, 'size', 0),
    mime: stringAt(record, 'mime'),
    previewable: booleanAt(record, 'previewable'),
    url,
  };
}

function parseEntryBase(record: JsonRecord) {
  return {
    id: stringAt(record, 'id'),
    seq: integerAt(record, 'seq', 1),
    createdAt: stringAt(record, 'created_at'),
    senderLabel: nullableStringAt(record, 'sender_label'),
    sourceIp: stringAt(record, 'source_ip'),
    ...(typeof record.avatar === 'number' && Number.isInteger(record.avatar) && { avatar: record.avatar }),
    ...(record.is_host === true && { isHost: true }),
  };
}

export function parseEntryDto(value: unknown): Entry {
  const record = recordAt(value, 'entry');
  const base = parseEntryBase(record);
  const kind = record.kind;

  if (kind === 'text') {
    const entry: TextEntry = {
      ...base,
      kind: 'text',
      text: stringAt(record, 'text'),
    };
    return entry;
  }
  if (kind === 'file') {
    const entry: FileEntry = {
      ...base,
      kind: 'file',
      file: parseFileInfo(record.file),
    };
    return entry;
  }
  throw new Error('entry.kind must be "text" or "file"');
}

export function parseEntryEnvelopeDto(value: unknown): Entry {
  const record = recordAt(value, 'response');
  return parseEntryDto(record.entry);
}

export function parseCreatedRoomDto(value: unknown): CreatedRoom {
  const record = recordAt(value, 'created room');
  return {
    inviteCode: stringAt(record, 'invite_code'),
    hostToken: stringAt(record, 'host_token'),
    createdAt: stringAt(record, 'created_at'),
    expiresAt: stringAt(record, 'expires_at'),
    ...(record.sender_profiles === true && { senderProfiles: true }),
  };
}

export function parseSnapshotDto(value: unknown): RoomSnapshot {
  const record = recordAt(value, 'snapshot');
  const entriesValue = record.entries;
  if (!Array.isArray(entriesValue)) {
    throw new Error('entries must be an array');
  }
  return {
    room: parseRoomTimes(record.room),
    entries: entriesValue.map(parseEntryDto),
  };
}
