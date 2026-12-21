import { describe, expect, it, vi } from 'vitest';

import { readRuntimeConfig } from '../app-config';
import type {
  CreatedRoom,
  FileInfo,
  RoomSnapshot,
} from '../domain/types';
import {
  RoomCrateError,
  isHostInvalid,
  isRoomUnavailable,
} from './errors';
import { createHttpRoomApi } from './room-api';

interface FetchCall {
  url: string;
  init: RequestInit | undefined;
}

type FetchHandler = (
  url: string,
  init: RequestInit | undefined,
) => Response | Promise<Response>;

function setup(handler: FetchHandler, rawOrigin = '') {
  const calls: FetchCall[] = [];
  const fetchImpl = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.toString()
            : input.url;
      calls.push({ url, init });
      return handler(url, init);
    },
  ) as unknown as typeof fetch;

  return {
    api: createHttpRoomApi(readRuntimeConfig(rawOrigin), fetchImpl),
    calls,
    fetchImpl,
  };
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

function headersOf(init: RequestInit | undefined): Record<string, string> {
  return init?.headers as Record<string, string>;
}

const createdDto = {
  invite_code: 'K7Q2M9',
  host_token: 'host-token',
  created_at: '2026-12-18T03:00:00Z',
  expires_at: '2026-12-19T03:00:00Z',
  ignored_by_client: true,
};

const textDto = {
  id: 'e_text',
  seq: 1,
  kind: 'text',
  created_at: '2026-12-18T03:05:00Z',
  sender_label: 'Alice',
  source_ip: '192.168.1.108',
  text: 'hello\n  <b>literal</b>',
  ignored_by_client: 'x',
};

const fileDto = {
  id: 'e_file',
  seq: 2,
  kind: 'file',
  created_at: '2026-12-18T03:06:00Z',
  sender_label: null,
  source_ip: '192.168.1.109',
  file: {
    name: '<img onerror=alert(1)>.png',
    size: 123,
    mime: 'image/png',
    previewable: true,
    url: '/api/v1/files/e_file',
    ignored_by_client: 'x',
  },
  ignored_by_client: 'x',
};

const fileInfo: FileInfo = {
  name: 'report.pdf',
  size: 123,
  mime: 'application/pdf',
  previewable: false,
  url: '/api/v1/files/e_file',
};

async function captureError(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(RoomCrateError);
    return error as RoomCrateError;
  }
  throw new Error('Expected the operation to reject with RoomCrateError');
}

async function readBlobBytes(blob: Blob): Promise<number[]> {
  if (typeof blob.arrayBuffer === 'function') {
    return [...new Uint8Array(await blob.arrayBuffer())];
  }
  const buffer = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as ArrayBuffer);
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
  return [...new Uint8Array(buffer)];
}

describe('RoomApi createRoom', () => {
  it('posts without credentials or a body and maps the created room', async () => {
    const { api, calls } = setup(() => jsonResponse(createdDto, 201));

    const room: CreatedRoom = await api.createRoom();

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('/api/v1/rooms');
    expect(calls[0].init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
    });
    expect(calls[0].init?.body).toBeUndefined();
    expect(headersOf(calls[0].init)).toEqual({});
    expect(room).toEqual({
      inviteCode: 'K7Q2M9',
      hostToken: 'host-token',
      createdAt: '2026-12-18T03:00:00Z',
      expiresAt: '2026-12-19T03:00:00Z',
    });
  });

  it('uses the configured origin and maps malformed success to invalid_response', async () => {
    const { api, calls } = setup(
      () => jsonResponse({ ...createdDto, host_token: 42 }, 201),
      'http://host.example:8080/',
    );

    const error = await captureError(() => api.createRoom());

    expect(calls[0].url).toBe('http://host.example:8080/api/v1/rooms');
    expect(error.kind).toBe('invalid_response');
    expect(error.status).toBe(201);
  });
});

describe('RoomApi snapshot and text', () => {
  it('reads a snapshot with only X-Room-Code and maps entries while ignoring unknown fields', async () => {
    const snapshotDto = {
      room: {
        created_at: '2026-12-18T03:00:00Z',
        expires_at: '2026-12-19T03:00:00Z',
        extra: 'ignored',
      },
      entries: [textDto, fileDto],
      extra: 'ignored',
    };
    const { api, calls } = setup(() =>
      jsonResponse(snapshotDto, 200),
    );

    const snapshot: RoomSnapshot = await api.getSnapshot('K7Q2M9');

    expect(calls[0].url).toBe('/api/v1/room/entries');
    expect(calls[0].init).toMatchObject({
      method: 'GET',
      credentials: 'omit',
    });
    expect(headersOf(calls[0].init)).toEqual({
      'X-Room-Code': 'K7Q2M9',
    });
    expect(snapshot).toEqual({
      room: {
        createdAt: '2026-12-18T03:00:00Z',
        expiresAt: '2026-12-19T03:00:00Z',
      },
      entries: [
        {
          id: 'e_text',
          seq: 1,
          kind: 'text',
          createdAt: '2026-12-18T03:05:00Z',
          senderLabel: 'Alice',
          sourceIp: '192.168.1.108',
          text: 'hello\n  <b>literal</b>',
        },
        {
          id: 'e_file',
          seq: 2,
          kind: 'file',
          createdAt: '2026-12-18T03:06:00Z',
          senderLabel: null,
          sourceIp: '192.168.1.109',
          file: {
            name: '<img onerror=alert(1)>.png',
            size: 123,
            mime: 'image/png',
            previewable: true,
            url: '/api/v1/files/e_file',
          },
        },
      ],
    });
  });

  it.each([
    ['non-JSON snapshot', 'not json', '/api/v1/room/entries'],
    ['missing entries array', { room: {} }, '/api/v1/room/entries'],
  ])('maps %s to invalid_response', async (_name, body, expectedUrl) => {
    const { api, calls } = setup(() =>
      typeof body === 'string'
        ? new Response(body, { status: 200 })
        : jsonResponse(body, 200),
    );

    const error = await captureError(() => api.getSnapshot('K7Q2M9'));

    expect(calls[0].url).toBe(expectedUrl);
    expect(error.kind).toBe('invalid_response');
    expect(error.status).toBe(200);
  });

  it.each([
    'https://evil.example/file',
    '/api/v1/rooms',
    '/api/v1/files/../x',
  ])('rejects a snapshot file URL %s as invalid_response', async (badUrl) => {
    const malformedSnapshot = {
      room: {
        created_at: '2026-12-18T03:00:00Z',
        expires_at: '2026-12-19T03:00:00Z',
      },
      entries: [{ ...fileDto, file: { ...fileDto.file, url: badUrl } }],
    };
    const { api, calls } = setup(() => jsonResponse(malformedSnapshot, 200));

    const error = await captureError(() => api.getSnapshot('K7Q2M9'));

    expect(calls).toHaveLength(1);
    expect(error.kind).toBe('invalid_response');
    expect(error.status).toBe(200);
  });

  it('sends raw text and a null label as JSON with only room auth', async () => {
    const { api, calls } = setup(() =>
      jsonResponse({ entry: textDto }, 201),
    );

    const entry = await api.sendText(
      'K7Q2M9',
      '  line 1\nline 2  ',
      null,
    );

    expect(calls[0].url).toBe('/api/v1/room/text');
    expect(calls[0].init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
    });
    expect(headersOf(calls[0].init)).toEqual({
      'X-Room-Code': 'K7Q2M9',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({
      text: '  line 1\nline 2  ',
      sender_label: null,
    });
    expect(entry.kind).toBe('text');
  });

  it('sends a non-empty label and rejects a malformed text entry envelope', async () => {
    const valid = setup(() => jsonResponse({ entry: textDto }, 201));
    await valid.api.sendText('K7Q2M9', 'text', 'Alice');
    expect(JSON.parse(String(valid.calls[0].init?.body))).toEqual({
      text: 'text',
      sender_label: 'Alice',
    });

    const malformed = setup(() =>
      jsonResponse(
        { entry: { ...textDto, text: 12 }, unexpected: 'ignored' },
        201,
      ),
    );
    const error = await captureError(() =>
      malformed.api.sendText('K7Q2M9', 'text', null),
    );
    expect(error.kind).toBe('invalid_response');
    expect(error.status).toBe(201);
  });
});

describe('RoomApi uploadFile', () => {
  it('sends one FormData file without hand-writing Content-Type', async () => {
    const emptyFile = new File([], 'empty.bin', {
      type: 'application/octet-stream',
    });
    const { api, calls } = setup(() =>
      jsonResponse({ entry: fileDto }, 201),
    );

    const entry = await api.uploadFile(
      'K7Q2M9',
      emptyFile,
      '<b>sender</b>',
    );

    expect(calls[0].url).toBe('/api/v1/room/files');
    expect(calls[0].init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
    });
    expect(headersOf(calls[0].init)).toEqual({
      'X-Room-Code': 'K7Q2M9',
    });
    const body = calls[0].init?.body;
    expect(body).toBeInstanceOf(FormData);
    const form = body as FormData;
    expect([...form.keys()]).toEqual(['file', 'sender_label']);
    const uploaded = form.get('file') as File;
    expect(uploaded.name).toBe('empty.bin');
    expect(uploaded.size).toBe(0);
    expect(form.getAll('sender_label')).toEqual(['<b>sender</b>']);
    expect(entry.kind).toBe('file');
  });

  it('omits sender_label when it is null and keeps arbitrary file names', async () => {
    const file = new File(['<svg onload=alert(1)>'], '<svg>.svg', {
      type: 'image/svg+xml',
    });
    const { api, calls } = setup(() =>
      jsonResponse({ entry: fileDto }, 201),
    );

    await api.uploadFile('K7Q2M9', file, null);

    const form = calls[0].init?.body as FormData;
    expect([...form.keys()]).toEqual(['file']);
    const uploaded = form.get('file') as File;
    expect(uploaded.name).toBe('<svg>.svg');
    expect(uploaded.type).toBe('image/svg+xml');
  });

  it('rejects a malformed file entry in a successful response', async () => {
    const malformedEntry = {
      ...fileDto,
      file: { ...fileDto.file, previewable: 'yes' },
    };
    const { api } = setup(() =>
      jsonResponse({ entry: malformedEntry }, 201),
    );

    const error = await captureError(() =>
      api.uploadFile('K7Q2M9', new File(['x'], 'x.txt'), null),
    );

    expect(error.kind).toBe('invalid_response');
    expect(error.status).toBe(201);
  });

  it('rejects an invalid file URL in a successful upload response', async () => {
    const malformedEntry = {
      ...fileDto,
      file: { ...fileDto.file, url: 'https://evil.example/file' },
    };
    const { api } = setup(() =>
      jsonResponse({ entry: malformedEntry }, 201),
    );

    const error = await captureError(() =>
      api.uploadFile('K7Q2M9', new File(['x'], 'x.txt'), null),
    );

    expect(error.kind).toBe('invalid_response');
    expect(error.status).toBe(201);
  });
});

describe('RoomApi host operations and download', () => {
  it('deletes an entry with only X-Host-Token and accepts 204 without JSON', async () => {
    const { api, calls } = setup(() => new Response(null, { status: 204 }));

    await api.deleteEntry('host-token', 'e_a/b c');

    expect(calls[0].url).toBe('/api/v1/room/entries/e_a%2Fb%20c');
    expect(calls[0].init).toMatchObject({
      method: 'DELETE',
      credentials: 'omit',
    });
    expect(headersOf(calls[0].init)).toEqual({
      'X-Host-Token': 'host-token',
    });
    expect(calls[0].init?.body).toBeUndefined();
  });

  it('closes a room with only X-Host-Token and accepts 204', async () => {
    const { api, calls } = setup(() => new Response(null, { status: 204 }));

    await api.closeRoom('host-token');

    expect(calls[0].url).toBe('/api/v1/room/close');
    expect(calls[0].init).toMatchObject({
      method: 'POST',
      credentials: 'omit',
    });
    expect(headersOf(calls[0].init)).toEqual({
      'X-Host-Token': 'host-token',
    });
    expect(calls[0].init?.body).toBeUndefined();
  });

  it('downloads with X-Room-Code header and never puts a code query in the URL', async () => {
    const { api, calls } = setup(
      () =>
        new Response(new Uint8Array([1, 2, 3]), {
          status: 200,
          headers: { 'Content-Type': 'application/octet-stream' },
        }),
    );

    const blob = await api.downloadFile('K7Q2M9', fileInfo);

    expect(calls[0].url).toBe('/api/v1/files/e_file');
    expect(calls[0].url).not.toContain('?');
    expect(calls[0].init).toMatchObject({
      method: 'GET',
      credentials: 'omit',
    });
    expect(headersOf(calls[0].init)).toEqual({
      'X-Room-Code': 'K7Q2M9',
    });
    expect(blob.size).toBe(3);
    expect(await readBlobBytes(blob)).toEqual([1, 2, 3]);
  });

  it('rejects a download error body as an API error', async () => {
    const { api } = setup(() =>
      jsonResponse(
        { error: { code: 'entry_not_found', message: '条目不存在或已删除' } },
        404,
      ),
    );

    const error = await captureError(() =>
      api.downloadFile('K7Q2M9', fileInfo),
    );

    expect(error.kind).toBe('api');
    expect(error.status).toBe(404);
    expect(error.code).toBe('entry_not_found');
  });

  it('rejects an invalid file URL without calling fetch', async () => {
    const { api, calls } = setup(() => new Response('unused'));

    const error = await captureError(() =>
      api.downloadFile('K7Q2M9', {
        ...fileInfo,
        url: 'https://evil.example/file',
      }),
    );

    expect(error.kind).toBe('invalid_response');
    expect(error.status).toBeNull();
    expect(calls).toHaveLength(0);
  });
});

describe('RoomApi error handling', () => {
  it('maps API error JSON and Retry-After seconds without retrying', async () => {
    const { api, fetchImpl } = setup(() =>
      jsonResponse(
        {
          error: {
            code: 'rate_limited',
            message: '请求过于频繁，请稍后重试',
          },
        },
        429,
        { 'Retry-After': '7' },
      ),
    );

    const error = await captureError(() => api.createRoom());

    expect(error.kind).toBe('api');
    expect(error.status).toBe(429);
    expect(error.code).toBe('rate_limited');
    expect(error.retryAfterSeconds).toBe(7);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each(['soon', '-1', ''])(
    'parses invalid Retry-After %j as null',
    async (retryAfter) => {
      const { api } = setup(() =>
        jsonResponse(
          {
            error: {
              code: 'server_busy',
              message: '服务器暂时无法处理请求，请稍后重试',
            },
          },
          503,
          { 'Retry-After': retryAfter },
        ),
      );

      const error = await captureError(() => api.createRoom());

      expect(error.kind).toBe('api');
      expect(error.retryAfterSeconds).toBeNull();
    },
  );

  it('maps a non-contract error body to invalid_response with the HTTP status', async () => {
    const { api } = setup(
      () => new Response('<html>bad gateway</html>', { status: 502 }),
    );

    const error = await captureError(() => api.createRoom());

    expect(error.kind).toBe('invalid_response');
    expect(error.status).toBe(502);
    expect(isRoomUnavailable(error)).toBe(false);
    expect(isHostInvalid(error)).toBe(false);
  });

  it('maps fetch rejection to a network error without retrying', async () => {
    const fetchImpl = vi.fn(
      async () => Promise.reject(new Error('offline')),
    ) as unknown as typeof fetch;
    const api = createHttpRoomApi(readRuntimeConfig(''), fetchImpl);

    const error = await captureError(() => api.createRoom());

    expect(error.kind).toBe('network');
    expect(error.status).toBeNull();
    expect(error.code).toBeNull();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('preserves room_not_found and invalid_host_token classification', async () => {
    const room = setup(() =>
      jsonResponse(
        { error: { code: 'room_not_found', message: '房间不存在或已关闭' } },
        404,
      ),
    );
    const host = setup(() =>
      jsonResponse(
        { error: { code: 'invalid_host_token', message: '管理令牌无效' } },
        403,
      ),
    );

    const roomError = await captureError(() => room.api.getSnapshot('K7Q2M9'));
    const hostError = await captureError(() =>
      host.api.closeRoom('host-token'),
    );

    expect(isRoomUnavailable(roomError)).toBe(true);
    expect(hostError.code).toBe('invalid_host_token');
    expect(isHostInvalid(hostError)).toBe(true);
    expect(isRoomUnavailable(hostError)).toBe(false);
  });
});

it('sends profile headers only when supplied and reads server-confirmed roles', async () => {
  const { api, calls } = setup(() =>
    jsonResponse({ entry: { ...textDto, avatar: 0, is_host: true } }, 201));
  const entry = await api.sendText('K7Q2M9', 'hello', 'Alice', {
    avatar: 0, hostToken: 'host-token',
  });
  expect(entry).toMatchObject({ avatar: 0, isHost: true });
  expect(headersOf(calls[0].init)).toMatchObject({
    'X-Room-Avatar': '0', 'X-Host-Token': 'host-token',
  });
  expect(calls[0].init?.redirect).toBe('error');
  expect(calls[0].init?.body).not.toContain('host-token');
  await api.uploadFile('K7Q2M9', new File(['hi'], 'a.txt'), null, {
    avatar: 3, hostToken: null,
  });
  expect(headersOf(calls[1].init)).toEqual({ 'X-Room-Code': 'K7Q2M9', 'X-Room-Avatar': '3' });
});
