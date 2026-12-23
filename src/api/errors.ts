import type { Translate, TranslationKey } from '../i18n';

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

const API_ERROR_KEYS: Readonly<Record<string, TranslationKey>> = {
  room_not_found: 'errors.roomUnavailable',
  invalid_host_token: 'errors.invalidHostToken',
  entry_not_found: 'errors.entryNotFound',
  invalid_request: 'errors.invalidRequest',
  not_found: 'errors.notFound',
  method_not_allowed: 'errors.methodNotAllowed',
  content_too_large: 'errors.contentTooLarge',
  unsupported_media_type: 'errors.unsupportedMediaType',
  rate_limited: 'errors.rateLimited',
  internal_error: 'errors.internalError',
  server_busy: 'errors.serverBusy',
  storage_exceeded: 'errors.storageExceeded',
};

export function errorMessage(error: RoomCrateError, t: Translate): string {
  if (error.kind === 'network') {
    return t('errors.network');
  }
  if (error.kind === 'invalid_response') {
    return t('errors.invalidResponse');
  }

  const knownKey = error.code === null ? undefined : API_ERROR_KEYS[error.code];
  const message =
    knownKey !== undefined
      ? t(knownKey)
      : error.message.trim() || t('errors.fallback');

  const canRetryLater = error.status === 429 || error.status === 503;
  if (canRetryLater && error.retryAfterSeconds !== null) {
    return t('errors.retryAfter', {
      message,
      seconds: error.retryAfterSeconds,
    });
  }
  return message;
}
