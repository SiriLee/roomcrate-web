import type { Page, Request, Route } from '@playwright/test';

export const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

interface FakeTextEntry {
  id: string;
  seq: number;
  createdAt: string;
  senderLabel: string | null;
  sourceIp: string;
  kind: 'text';
  text: string;
}

interface FakeFileEntry {
  id: string;
  seq: number;
  createdAt: string;
  senderLabel: string | null;
  sourceIp: string;
  kind: 'file';
  name: string;
  bytes: Buffer;
  mime: string;
  previewable: boolean;
}

type FakeEntry = FakeTextEntry | FakeFileEntry;

interface FakeRoom {
  inviteCode: string;
  hostToken: string;
  createdAt: string;
  expiresAt: string;
  nextSeq: number;
  entries: FakeEntry[];
}

export interface SnapshotFailure {
  status: number;
  code: string;
  message: string;
  retryAfterSeconds?: number;
}

export interface FakeFileGet {
  entryId: string;
  entryName: string | null;
  hasCodeQuery: boolean;
  codeQueryValues: string[];
  roomHeader: string | null;
  status: number;
  contentType: string | null;
  disposition: string | null;
}

const INVITE_CODES = ['K7Q2M9', 'ABCD12', 'Z9Y8X7', 'QRST23'];
const SOURCE_IP = '192.0.2.10';
const HOST_PREFIX = 'fake-host-';

function nowIso(): string {
  return new Date().toISOString();
}

function expiresIso(): string {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
}

function normalizeCode(input: string | undefined | null): string | null {
  if (input === null || input === undefined) {
    return null;
  }
  const normalized = input
    .trim()
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/I/g, '1')
    .replace(/L/g, '1');
  return normalized.length > 0 ? normalized : null;
}

function sanitizeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? 'file';
  let cleaned = '';
  for (const character of base) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f) {
      continue;
    }
    cleaned += character;
  }
  cleaned = cleaned.trim();
  return cleaned.length > 0 ? cleaned : 'file';
}

function sniffBitmap(bytes: Buffer): { mime: string } | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { mime: 'image/png' };
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg' };
  }
  if (
    bytes.length >= 6 &&
    (bytes.subarray(0, 6).toString('ascii') === 'GIF87a' ||
      bytes.subarray(0, 6).toString('ascii') === 'GIF89a')
  ) {
    return { mime: 'image/gif' };
  }
  if (
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString('ascii') === 'RIFF' &&
    bytes.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mime: 'image/webp' };
  }
  return null;
}

interface ParsedPart {
  name: string;
  filename: string | null;
  contentType: string | null;
  data: Buffer;
}

interface MultipartResult {
  kind: 'ok' | 'unsupported' | 'invalid';
  files?: ParsedPart[];
  senderLabel?: string | null;
  senderLabelCount?: number;
}

function parseMultipart(body: Buffer, contentType: string): MultipartResult {
  if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
    return { kind: 'unsupported' };
  }
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  const boundary = (boundaryMatch?.[1] ?? boundaryMatch?.[2] ?? '').trim();
  if (!boundary) {
    return { kind: 'unsupported' };
  }

  const delimiter = Buffer.from(`--${boundary}`);
  const crlf = Buffer.from('\r\n');
  const parts: Buffer[] = [];
  let position = body.indexOf(delimiter);
  if (position < 0) {
    return { kind: 'invalid' };
  }
  position += delimiter.length;

  while (position < body.length) {
    if (body.subarray(position, position + 2).equals(Buffer.from('--'))) {
      break;
    }
    if (body.subarray(position, position + 2).equals(crlf)) {
      position += 2;
    }
    const next = body.indexOf(delimiter, position);
    if (next < 0) {
      return { kind: 'invalid' };
    }
    let part = body.subarray(position, next);
    if (part.length >= 2 && part.subarray(part.length - 2).equals(crlf)) {
      part = part.subarray(0, part.length - 2);
    }
    parts.push(part);
    position = next + delimiter.length;
  }

  const parsed: ParsedPart[] = [];
  for (const part of parts) {
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd < 0) {
      return { kind: 'invalid' };
    }
    const headerText = part.subarray(0, headerEnd).toString('utf8');
    const data = part.subarray(headerEnd + 4);
    const dispositionLine =
      headerText
        .split('\r\n')
        .find((line) => line.toLowerCase().startsWith('content-disposition:')) ?? '';
    const nameMatch = /name="([^"]*)"/i.exec(dispositionLine);
    if (!nameMatch) {
      return { kind: 'invalid' };
    }
    const filenameMatch = /filename="([^"]*)"/i.exec(dispositionLine);
    const typeLine =
      headerText
        .split('\r\n')
        .find((line) => line.toLowerCase().startsWith('content-type:')) ?? '';
    parsed.push({
      name: nameMatch[1],
      filename: filenameMatch ? filenameMatch[1] : null,
      contentType: typeLine ? typeLine.slice(typeLine.indexOf(':') + 1).trim() : null,
      data,
    });
  }

  const files = parsed.filter((part) => part.name === 'file');
  const labels = parsed.filter((part) => part.name === 'sender_label');
  const senderLabel =
    labels.length === 0
      ? null
      : labels[0].data.toString('utf8').trim() || null;
  return {
    kind: 'ok',
    files,
    senderLabel,
    senderLabelCount: labels.length,
  };
}

function contentDisposition(type: 'inline' | 'attachment', name: string): string {
  const ascii = name.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(name).replace(
    /['()*]/g,
    (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export class FakeRoomBackend {
  private rooms = new Map<string, FakeRoom>();
  private snapshotFailures = new Map<string, SnapshotFailure>();
  private inviteIndex = 0;
  private roomCounter = 0;
  private nextEntryId = 0;

  readonly uploadLog: Array<{
    name: string;
    startedAt: number;
    finishedAt: number;
  }> = [];
  activeUploads = 0;
  maxConcurrentUploads = 0;
  readonly fileGets: FakeFileGet[] = [];
  readonly snapshotRequests: Array<{
    code: string | null;
    status: number;
  }> = [];

  seedRoom(inviteCode?: string, hostToken?: string): {
    inviteCode: string;
    hostToken: string;
  } {
    const code = inviteCode ?? this.nextInviteCode();
    const token = hostToken ?? `${HOST_PREFIX}${++this.roomCounter}`;
    if (this.rooms.has(code)) {
      return { inviteCode: code, hostToken: this.rooms.get(code)!.hostToken };
    }
    this.rooms.set(code, {
      inviteCode: code,
      hostToken: token,
      createdAt: nowIso(),
      expiresAt: expiresIso(),
      nextSeq: 1,
      entries: [],
    });
    return { inviteCode: code, hostToken: token };
  }

  hasRoom(inviteCode: string): boolean {
    return this.rooms.has(normalizeCode(inviteCode) ?? inviteCode);
  }

  addExternalText(
    inviteCode: string,
    text: string,
    senderLabel: string | null = 'Other',
  ): string {
    const room = this.rooms.get(normalizeCode(inviteCode) ?? inviteCode);
    if (!room) {
      throw new Error(`Fake room does not exist: ${inviteCode}`);
    }
    return this.addTextEntry(room, text, senderLabel).id;
  }

  queueSnapshotFailure(inviteCode: string, failure: SnapshotFailure): void {
    this.snapshotFailures.set(
      normalizeCode(inviteCode) ?? inviteCode,
      failure,
    );
  }

  async handle(route: Route, request: Request): Promise<void> {
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    const headers = request.headers();

    if (method === 'POST' && path === '/api/v1/rooms') {
      await this.handleCreateRoom(route);
      return;
    }
    if (method === 'GET' && path === '/api/v1/room/entries') {
      await this.handleSnapshot(route, headers['x-room-code']);
      return;
    }
    if (method === 'POST' && path === '/api/v1/room/text') {
      await this.handleSendText(route, request, headers['x-room-code']);
      return;
    }
    if (method === 'POST' && path === '/api/v1/room/files') {
      await this.handleUploadFile(route, request, headers['x-room-code']);
      return;
    }
    if (method === 'POST' && path === '/api/v1/room/close') {
      await this.handleCloseRoom(route, headers['x-host-token']);
      return;
    }
    const deleteMatch = /^\/api\/v1\/room\/entries\/([^/]+)$/.exec(path);
    if (method === 'DELETE' && deleteMatch) {
      await this.handleDeleteEntry(
        route,
        headers['x-host-token'],
        decodeURIComponent(deleteMatch[1]),
      );
      return;
    }
    const fileMatch = /^\/api\/v1\/files\/([^/]+)$/.exec(path);
    if (method === 'GET' && fileMatch) {
      await this.handleFileGet(
        route,
        url,
        headers['x-room-code'],
        decodeURIComponent(fileMatch[1]),
      );
      return;
    }
    await this.respondError(route, 404, 'not_found', 'API path not found');
  }

  private nextInviteCode(): string {
    const code =
      INVITE_CODES[this.inviteIndex] ??
      `R${String(++this.inviteIndex).padStart(5, '0')}`;
    this.inviteIndex += 1;
    return code;
  }

  private openRoomByCode(input: string | undefined): FakeRoom | null {
    const code = normalizeCode(input);
    return code ? this.rooms.get(code) ?? null : null;
  }

  private openRoomByHostToken(token: string | undefined): FakeRoom | null {
    if (!token) {
      return null;
    }
    for (const room of this.rooms.values()) {
      if (room.hostToken === token) {
        return room;
      }
    }
    return null;
  }

  private addTextEntry(
    room: FakeRoom,
    text: string,
    senderLabel: string | null,
  ): FakeTextEntry {
    this.nextEntryId += 1;
    const entry: FakeTextEntry = {
      id: `entry-${this.nextEntryId}`,
      seq: room.nextSeq++,
      createdAt: nowIso(),
      senderLabel,
      sourceIp: SOURCE_IP,
      kind: 'text',
      text,
    };
    room.entries.push(entry);
    return entry;
  }

  private addFileEntry(
    room: FakeRoom,
    name: string,
    bytes: Buffer,
    senderLabel: string | null,
  ): FakeFileEntry {
    this.nextEntryId += 1;
    const bitmap = bytes.length > 0 ? sniffBitmap(bytes) : null;
    const entry: FakeFileEntry = {
      id: `entry-${this.nextEntryId}`,
      seq: room.nextSeq++,
      createdAt: nowIso(),
      senderLabel,
      sourceIp: SOURCE_IP,
      kind: 'file',
      name: sanitizeFileName(name),
      bytes,
      mime: bitmap?.mime ?? 'application/octet-stream',
      previewable: bitmap !== null,
    };
    room.entries.push(entry);
    return entry;
  }

  private entryDto(entry: FakeEntry): unknown {
    const base = {
      id: entry.id,
      seq: entry.seq,
      created_at: entry.createdAt,
      sender_label: entry.senderLabel,
      source_ip: entry.sourceIp,
    };
    if (entry.kind === 'text') {
      return { ...base, kind: 'text', text: entry.text };
    }
    return {
      ...base,
      kind: 'file',
      file: {
        name: entry.name,
        size: entry.bytes.length,
        mime: entry.mime,
        previewable: entry.previewable,
        url: `/api/v1/files/${entry.id}`,
      },
    };
  }

  private async respondJson(
    route: Route,
    status: number,
    payload: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<void> {
    await route.fulfill({
      status,
      headers: {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
        'access-control-expose-headers': 'Retry-After',
        ...extraHeaders,
      },
      body: JSON.stringify(payload),
    });
  }

  private async respondError(
    route: Route,
    status: number,
    code: string,
    message: string,
    retryAfterSeconds?: number,
  ): Promise<void> {
    const headers: Record<string, string> = {};
    if (retryAfterSeconds !== undefined) {
      headers['Retry-After'] = String(retryAfterSeconds);
    }
    await this.respondJson(
      route,
      status,
      { error: { code, message } },
      headers,
    );
  }

  private async handleCreateRoom(route: Route): Promise<void> {
    const inviteCode = this.nextInviteCode();
    const hostToken = `${HOST_PREFIX}${++this.roomCounter}`;
    const createdAt = nowIso();
    const expiresAt = expiresIso();
    this.rooms.set(inviteCode, {
      inviteCode,
      hostToken,
      createdAt,
      expiresAt,
      nextSeq: 1,
      entries: [],
    });
    await this.respondJson(route, 201, {
      invite_code: inviteCode,
      host_token: hostToken,
      created_at: createdAt,
      expires_at: expiresAt,
    });
  }

  private async handleSnapshot(
    route: Route,
    codeHeader: string | undefined,
  ): Promise<void> {
    const code = normalizeCode(codeHeader);
    const queuedFailure = code ? this.snapshotFailures.get(code) : undefined;
    if (queuedFailure) {
      if (code) {
        this.snapshotFailures.delete(code);
      }
      this.snapshotRequests.push({ code, status: queuedFailure.status });
      await this.respondError(
        route,
        queuedFailure.status,
        queuedFailure.code,
        queuedFailure.message,
        queuedFailure.retryAfterSeconds,
      );
      return;
    }

    const room = this.openRoomByCode(codeHeader);
    if (!room) {
      this.snapshotRequests.push({ code, status: 404 });
      await this.respondError(route, 404, 'room_not_found', '房间不存在或已关闭');
      return;
    }
    this.snapshotRequests.push({ code: room.inviteCode, status: 200 });
    await this.respondJson(route, 200, {
      room: {
        created_at: room.createdAt,
        expires_at: room.expiresAt,
      },
      entries: room.entries.map((entry) => this.entryDto(entry)),
    });
  }

  private async handleSendText(
    route: Route,
    request: Request,
    codeHeader: string | undefined,
  ): Promise<void> {
    const room = this.openRoomByCode(codeHeader);
    if (!room) {
      await this.respondError(route, 404, 'room_not_found', '房间不存在或已关闭');
      return;
    }
    const contentType = (request.headers()['content-type'] ?? '').toLowerCase();
    if (!contentType.includes('application/json')) {
      await this.respondError(
        route,
        415,
        'unsupported_media_type',
        '需要 application/json',
      );
      return;
    }

    let body: unknown;
    try {
      body = JSON.parse(request.postDataBuffer()?.toString('utf8') ?? '');
    } catch {
      await this.respondError(route, 400, 'invalid_request', '请求体不是有效 JSON');
      return;
    }
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      await this.respondError(route, 400, 'invalid_request', '请求体格式错误');
      return;
    }
    const record = body as Record<string, unknown>;
    if (typeof record.text !== 'string' || record.text.trim() === '') {
      await this.respondError(route, 400, 'invalid_request', '文本不能为空');
      return;
    }
    const label = record.sender_label;
    if (label !== undefined && label !== null && typeof label !== 'string') {
      await this.respondError(route, 400, 'invalid_request', 'sender_label 格式错误');
      return;
    }
    const entry = this.addTextEntry(
      room,
      record.text,
      label === undefined || label === null ? null : label.trim() || null,
    );
    await this.respondJson(route, 201, { entry: this.entryDto(entry) });
  }

  private async handleUploadFile(
    route: Route,
    request: Request,
    codeHeader: string | undefined,
  ): Promise<void> {
    const room = this.openRoomByCode(codeHeader);
    if (!room) {
      await this.respondError(route, 404, 'room_not_found', '房间不存在或已关闭');
      return;
    }

    const body = request.postDataBuffer();
    const contentType = request.headers()['content-type'] ?? '';
    const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
    const boundary = (boundaryMatch?.[1] ?? boundaryMatch?.[2] ?? '').trim();
    if (
      !contentType.toLowerCase().startsWith('multipart/form-data') ||
      !boundary
    ) {
      await this.respondError(
        route,
        415,
        'unsupported_media_type',
        'multipart/form-data 缺少 boundary',
      );
      return;
    }
    if (!body || body.length === 0) {
      await this.respondError(route, 400, 'invalid_request', 'multipart 格式错误');
      return;
    }
    const parsed = parseMultipart(body, contentType);
    if (parsed.kind === 'unsupported') {
      await this.respondError(
        route,
        415,
        'unsupported_media_type',
        'multipart/form-data 缺少 boundary',
      );
      return;
    }
    if (parsed.kind === 'invalid') {
      await this.respondError(route, 400, 'invalid_request', 'multipart 格式错误');
      return;
    }
    const files = parsed.files ?? [];
    if (files.length !== 1 || (parsed.senderLabelCount ?? 0) > 1) {
      await this.respondError(
        route,
        400,
        'invalid_request',
        '必须且只能包含一个非空文件',
      );
      return;
    }

    const file = files[0];
    const filename = file.filename;
    if (filename === null || filename === '') {
      await this.respondError(
        route,
        400,
        'invalid_request',
        '必须且只能包含一个非空文件',
      );
      return;
    }
    const name = sanitizeFileName(filename);
    const startedAt = Date.now();
    this.activeUploads += 1;
    this.maxConcurrentUploads = Math.max(
      this.maxConcurrentUploads,
      this.activeUploads,
    );
    try {
      await delay(140);
      const entry = this.addFileEntry(
        room,
        name,
        file.data,
        parsed.senderLabel ?? null,
      );
      this.uploadLog.push({ name: entry.name, startedAt, finishedAt: Date.now() });
      await this.respondJson(route, 201, { entry: this.entryDto(entry) });
    } finally {
      this.activeUploads -= 1;
    }
  }

  private async handleDeleteEntry(
    route: Route,
    hostToken: string | undefined,
    entryId: string,
  ): Promise<void> {
    const room = this.openRoomByHostToken(hostToken);
    if (!room) {
      await this.respondError(route, 403, 'invalid_host_token', '管理凭证无效');
      return;
    }
    const index = room.entries.findIndex((entry) => entry.id === entryId);
    if (index < 0) {
      await this.respondError(route, 404, 'entry_not_found', '条目不存在或已删除');
      return;
    }
    room.entries.splice(index, 1);
    await route.fulfill({
      status: 204,
      headers: { 'cache-control': 'no-store' },
    });
  }

  private async handleCloseRoom(
    route: Route,
    hostToken: string | undefined,
  ): Promise<void> {
    const room = this.openRoomByHostToken(hostToken);
    if (!room) {
      await this.respondError(route, 403, 'invalid_host_token', '管理凭证无效');
      return;
    }
    this.rooms.delete(room.inviteCode);
    await route.fulfill({
      status: 204,
      headers: { 'cache-control': 'no-store' },
    });
  }

  private async handleFileGet(
    route: Route,
    url: URL,
    roomHeader: string | undefined,
    entryId: string,
  ): Promise<void> {
    const codeQueryValues = url.searchParams.getAll('code');
    const hasCodeQuery = codeQueryValues.length > 0;
    const log: FakeFileGet = {
      entryId,
      entryName: null,
      hasCodeQuery,
      codeQueryValues,
      roomHeader: roomHeader ?? null,
      status: 0,
      contentType: null,
      disposition: null,
    };
    this.fileGets.push(log);

    if (
      codeQueryValues.length > 1 ||
      (hasCodeQuery &&
        roomHeader !== undefined &&
        roomHeader !== codeQueryValues[0])
    ) {
      log.status = 400;
      await this.respondError(route, 400, 'invalid_request', '文件凭证冲突');
      return;
    }
    const code = hasCodeQuery ? codeQueryValues[0] : roomHeader;
    const room = this.openRoomByCode(code);
    if (!room) {
      log.status = 404;
      await this.respondError(route, 404, 'room_not_found', '房间不存在或已关闭');
      return;
    }
    const entry = room.entries.find(
      (candidate): candidate is FakeFileEntry =>
        candidate.kind === 'file' && candidate.id === entryId,
    );
    if (!entry) {
      log.status = 404;
      await this.respondError(route, 404, 'entry_not_found', '条目不存在或已删除');
      return;
    }
    log.entryName = entry.name;
    log.status = 200;
    log.contentType = entry.previewable ? entry.mime : 'application/octet-stream';
    log.disposition = contentDisposition(
      entry.previewable ? 'inline' : 'attachment',
      entry.name,
    );
    await route.fulfill({
      status: 200,
      headers: {
        'content-type': log.contentType,
        'content-disposition': log.disposition,
        'content-length': String(entry.bytes.length),
        'x-content-type-options': 'nosniff',
        'cache-control': 'no-store',
      },
      body: entry.bytes,
    });
  }
}

export async function installFakeRoomServer(
  page: Page,
  backend: FakeRoomBackend = new FakeRoomBackend(),
): Promise<FakeRoomBackend> {
  await page.route('**/api/v1/**', async (route) => {
    await backend.handle(route, route.request());
  });
  return backend;
}
