export type RoomCrateErrorKind = 'api' | 'network' | 'invalid_response';

export interface RoomCrateErrorInit {
  kind: RoomCrateErrorKind;
  message: string;
  status?: number | null;
  code?: string | null;
  retryAfterSeconds?: number | null;
}

export class RoomCrateError extends Error {
  readonly kind: RoomCrateErrorKind;
  readonly status: number | null;
  readonly code: string | null;
  readonly retryAfterSeconds: number | null;

  constructor(init: RoomCrateErrorInit) {
    super(init.message);
    this.name = 'RoomCrateError';
    this.kind = init.kind;
    this.status = init.status ?? null;
    this.code = init.code ?? null;
    this.retryAfterSeconds = init.retryAfterSeconds ?? null;
  }
}

export function isRoomUnavailable(error: RoomCrateError): boolean {
  return error.kind === 'api' && error.code === 'room_not_found';
}

export function isHostInvalid(error: RoomCrateError): boolean {
  return error.code === 'invalid_host_token';
}

export function errorMessage(error: RoomCrateError): string {
  if (error.kind === 'network') {
    return '网络异常，请检查连接后手动重试';
  }
  if (error.kind === 'invalid_response') {
    return '服务响应异常，请稍后手动重试';
  }
  if (error.code === 'room_not_found') {
    return '房间不存在或已关闭，请确认邀请码';
  }

  const message = error.message.trim() || '请求失败，请稍后手动重试';
  const canRetryLater = error.status === 429 || error.status === 503;
  if (canRetryLater && error.retryAfterSeconds !== null) {
    return `${message}（请 ${error.retryAfterSeconds} 秒后重试）`;
  }
  return message;
}
