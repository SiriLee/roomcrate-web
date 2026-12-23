import { buildApiUrl, resolveFileUrl, type RuntimeConfig } from '../app-config';
import type {
  CreatedRoom,
  Entry,
  FileInfo,
  RoomSnapshot,
} from '../domain/types';
import {
  parseCreatedRoomDto,
  parseEntryEnvelopeDto,
  parseSnapshotDto,
} from './dto';
import { RoomCrateError } from './errors';

export interface RoomApi {
  createRoom(): Promise<CreatedRoom>;
  getSnapshot(inviteCode: string): Promise<RoomSnapshot>;
  sendText(
    inviteCode: string,
    text: string,
    senderLabel: string | null,
  ): Promise<Entry>;
  uploadFile(
    inviteCode: string,
    file: File,
    senderLabel: string | null,
  ): Promise<Entry>;
  deleteEntry(hostToken: string, entryId: string): Promise<void>;
  closeRoom(hostToken: string): Promise<void>;
  downloadFile(inviteCode: string, file: FileInfo): Promise<Blob>;
}

type JsonParser<T> = (value: unknown) => T;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalidResponse(status: number | null): RoomCrateError {
  return new RoomCrateError({
    kind: 'invalid_response',
    status,
    message: 'The server response did not match the API contract',
  });
}

function networkError(error: unknown): RoomCrateError {
  return new RoomCrateError({
    kind: 'network',
    message: error instanceof Error ? error.message : 'Network request failed',
  });
}

function parseRetryAfter(value: string | null): number | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const seconds = Number(trimmed);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

async function toApiError(response: Response): Promise<RoomCrateError> {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return invalidResponse(response.status);
  }

  if (!isRecord(payload) || !isRecord(payload.error)) {
    return invalidResponse(response.status);
  }
  const { code, message } = payload.error;
  if (typeof code !== 'string' || typeof message !== 'string') {
    return invalidResponse(response.status);
  }

  return new RoomCrateError({
    kind: 'api',
    status: response.status,
    code,
    message,
    retryAfterSeconds: parseRetryAfter(response.headers.get('Retry-After')),
  });
}

export function createHttpRoomApi(
  config: RuntimeConfig,
  fetchImpl: typeof fetch = fetch,
): RoomApi {
  async function send(url: string, init: RequestInit): Promise<Response> {
    try {
      return await fetchImpl(url, init);
    } catch (error) {
      throw networkError(error);
    }
  }

  async function requestJson<T>(
    path: string,
    init: RequestInit,
    parse: JsonParser<T>,
  ): Promise<T> {
    const response = await send(buildApiUrl(config, path), init);
    if (!response.ok) {
      throw await toApiError(response);
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw invalidResponse(response.status);
    }

    try {
      return parse(payload);
    } catch {
      throw invalidResponse(response.status);
    }
  }

  async function requestEmpty(
    path: string,
    init: RequestInit,
  ): Promise<void> {
    const response = await send(buildApiUrl(config, path), init);
    if (!response.ok) {
      throw await toApiError(response);
    }
  }

  async function requestBlob(
    url: string,
    init: RequestInit,
  ): Promise<Blob> {
    const response = await send(url, init);
    if (!response.ok) {
      throw await toApiError(response);
    }
    try {
      return await response.blob();
    } catch {
      throw invalidResponse(response.status);
    }
  }

  return {
    createRoom() {
      return requestJson(
        '/rooms',
        {
          method: 'POST',
          headers: {},
          credentials: 'same-origin',
        },
        parseCreatedRoomDto,
      );
    },

    getSnapshot(inviteCode: string) {
      return requestJson(
        '/room/entries',
        {
          method: 'GET',
          headers: { 'X-Room-Code': inviteCode },
          credentials: 'same-origin',
        },
        parseSnapshotDto,
      );
    },

    sendText(inviteCode: string, text: string, senderLabel: string | null) {
      return requestJson(
        '/room/text',
        {
          method: 'POST',
          headers: {
            'X-Room-Code': inviteCode,
            'Content-Type': 'application/json',
          },
          credentials: 'same-origin',
          body: JSON.stringify({ text, sender_label: senderLabel }),
        },
        parseEntryEnvelopeDto,
      );
    },

    uploadFile(
      inviteCode: string,
      file: File,
      senderLabel: string | null,
    ) {
      const form = new FormData();
      form.append('file', file, file.name);
      if (senderLabel !== null) {
        form.append('sender_label', senderLabel);
      }
      return requestJson(
        '/room/files',
        {
          method: 'POST',
          headers: { 'X-Room-Code': inviteCode },
          credentials: 'same-origin',
          body: form,
        },
        parseEntryEnvelopeDto,
      );
    },

    deleteEntry(hostToken: string, entryId: string) {
      return requestEmpty(
        `/room/entries/${encodeURIComponent(entryId)}`,
        {
          method: 'DELETE',
          headers: { 'X-Host-Token': hostToken },
          credentials: 'same-origin',
        },
      );
    },

    closeRoom(hostToken: string) {
      return requestEmpty('/room/close', {
        method: 'POST',
        headers: { 'X-Host-Token': hostToken },
        credentials: 'same-origin',
      });
    },

    async downloadFile(inviteCode: string, file: FileInfo) {
      let url: string;
      try {
        url = resolveFileUrl(config, file.url);
      } catch {
        throw invalidResponse(null);
      }
      return requestBlob(url, {
        method: 'GET',
        headers: { 'X-Room-Code': inviteCode },
        credentials: 'same-origin',
      });
    },
  };
}
