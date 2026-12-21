export interface RoomTimes {
  senderProfiles?: boolean;
  createdAt: string;
  expiresAt: string;
}

export interface CreatedRoom extends RoomTimes {
  inviteCode: string;
  hostToken: string;
}

export interface RoomSnapshot {
  room: RoomTimes;
  entries: Entry[];
}

interface EntryBase {
  avatar?: number;
  isHost?: boolean;
  id: string;
  seq: number;
  createdAt: string;
  senderLabel: string | null;
  sourceIp: string;
}

export interface TextEntry extends EntryBase {
  kind: 'text';
  text: string;
}

export interface FileInfo {
  name: string;
  size: number;
  mime: string;
  previewable: boolean;
  url: string;
}

export interface FileEntry extends EntryBase {
  kind: 'file';
  file: FileInfo;
}

export type Entry = TextEntry | FileEntry;
