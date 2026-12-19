import { normalizeInviteCode } from '../domain/invite-code';

const ROOMS_KEY = 'roomcrate.rooms.v1';
const SENDER_LABEL_KEY = 'roomcrate.senderLabel.v1';

export interface SavedRoom {
  inviteCode: string;
  hostToken: string | null;
}

export interface RoomStorage {
  listRooms(): SavedRoom[];
  findByCode(inviteCode: string): SavedRoom | null;
  saveRoom(room: SavedRoom): boolean;
  removeRoom(inviteCode: string): boolean;
  getSenderLabel(): string;
  setSenderLabel(label: string): boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseSavedRoom(value: unknown): SavedRoom | null {
  if (!isRecord(value) || typeof value.inviteCode !== 'string') {
    return null;
  }
  const inviteCode = normalizeInviteCode(value.inviteCode);
  if (inviteCode === null) {
    return null;
  }
  if (value.hostToken !== null && typeof value.hostToken !== 'string') {
    return null;
  }
  return {
    inviteCode,
    hostToken: value.hostToken,
  };
}

function readRooms(storage: Storage): SavedRoom[] | null {
  let raw: string | null;
  try {
    raw = storage.getItem(ROOMS_KEY);
  } catch {
    return null;
  }
  if (raw === null) {
    return [];
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) {
    return [];
  }

  const rooms: SavedRoom[] = [];
  const seenInviteCodes = new Set<string>();
  for (const value of parsed) {
    const room = parseSavedRoom(value);
    if (room === null || seenInviteCodes.has(room.inviteCode)) {
      continue;
    }
    seenInviteCodes.add(room.inviteCode);
    rooms.push(room);
  }
  return rooms;
}

function resolveStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function createLocalRoomStorage(storage?: Storage | null): RoomStorage {
  const backing = resolveStorage(storage);
  if (backing === null) {
    return {
      listRooms: () => [],
      findByCode: () => null,
      saveRoom: () => false,
      removeRoom: () => false,
      getSenderLabel: () => '',
      setSenderLabel: () => false,
    };
  }

  return {
    listRooms() {
      return readRooms(backing) ?? [];
    },

    findByCode(inviteCode: string) {
      const normalized = normalizeInviteCode(inviteCode);
      if (normalized === null) {
        return null;
      }
      const rooms = readRooms(backing);
      return rooms?.find((room) => room.inviteCode === normalized) ?? null;
    },

    saveRoom(room: SavedRoom) {
      if (room.hostToken !== null && typeof room.hostToken !== 'string') {
        return false;
      }
      const normalized = normalizeInviteCode(room.inviteCode);
      if (normalized === null) {
        return false;
      }
      const rooms = readRooms(backing);
      if (rooms === null) {
        return false;
      }

      const nextRoom: SavedRoom = {
        inviteCode: normalized,
        hostToken: room.hostToken,
      };
      let replaced = false;
      const next = rooms.map((existing) => {
        if (existing.inviteCode === normalized) {
          replaced = true;
          return nextRoom;
        }
        return existing;
      });
      if (!replaced) {
        next.push(nextRoom);
      }

      try {
        backing.setItem(ROOMS_KEY, JSON.stringify(next));
        return true;
      } catch {
        return false;
      }
    },

    removeRoom(inviteCode: string) {
      const normalized = normalizeInviteCode(inviteCode) ?? inviteCode;
      const rooms = readRooms(backing);
      if (rooms === null) {
        return false;
      }

      const next = rooms.filter((room) => room.inviteCode !== normalized);
      if (next.length === rooms.length) {
        return true;
      }
      try {
        backing.setItem(ROOMS_KEY, JSON.stringify(next));
        return true;
      } catch {
        return false;
      }
    },

    getSenderLabel() {
      try {
        return backing.getItem(SENDER_LABEL_KEY) ?? '';
      } catch {
        return '';
      }
    },

    setSenderLabel(label: string) {
      try {
        backing.setItem(SENDER_LABEL_KEY, label);
        return true;
      } catch {
        return false;
      }
    },
  };
}
