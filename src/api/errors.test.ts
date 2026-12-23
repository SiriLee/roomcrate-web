import { describe, expect, it } from 'vitest';

import { translatorFor } from '../i18n';
import {
  RoomCrateError,
  errorMessage,
  isHostInvalid,
  isRoomUnavailable,
} from './errors';

const zh = translatorFor('zh-CN');
const en = translatorFor('en');

describe('RoomCrateError classification', () => {
  it('treats room_not_found as the terminal room error with the unified message', () => {
    const error = new RoomCrateError({
      kind: 'api',
      status: 404,
      code: 'room_not_found',
      message: '服务端的其他文案',
    });

    expect(error.name).toBe('RoomCrateError');
    expect(isRoomUnavailable(error)).toBe(true);
    expect(isHostInvalid(error)).toBe(false);
    expect(errorMessage(error, zh)).toBe('房间不存在或已关闭，请确认邀请码');
    expect(errorMessage(error, en)).toBe(
      'This room does not exist or has been closed. Check the invite code.',
    );
  });

  it('treats invalid_host_token as a management-only failure and localizes the known code', () => {
    const error = new RoomCrateError({
      kind: 'api',
      status: 403,
      code: 'invalid_host_token',
      message: '管理令牌无效',
    });

    expect(isHostInvalid(error)).toBe(true);
    expect(isRoomUnavailable(error)).toBe(false);
    expect(errorMessage(error, zh)).toBe('管理令牌无效');
    expect(errorMessage(error, en)).toBe('The host token is invalid.');
  });

  it.each([
    {
      error: new RoomCrateError({
        kind: 'network',
        message: 'connection reset',
      }),
      zh: /网络/,
      en: /Network error/,
    },
    {
      error: new RoomCrateError({
        kind: 'invalid_response',
        status: 200,
        message: 'body was not valid JSON',
      }),
      zh: /响应/,
      en: /Unexpected server response/,
    },
  ])(
    'keeps $error.kind failures distinct from room closure',
    ({ error, zh: zhPattern, en: enPattern }) => {
      expect(isRoomUnavailable(error)).toBe(false);
      expect(errorMessage(error, zh)).toMatch(zhPattern);
      expect(errorMessage(error, en)).toMatch(enPattern);
      expect(errorMessage(error, zh)).not.toBe('房间不存在或已关闭，请确认邀请码');
    },
  );

  it('adds localized Retry-After seconds for known rate limits', () => {
    const error = new RoomCrateError({
      kind: 'api',
      status: 429,
      code: 'rate_limited',
      message: '请求过于频繁，请稍后重试',
      retryAfterSeconds: 7,
    });

    expect(errorMessage(error, zh)).toBe(
      '请求过于频繁，请稍后重试（请 7 秒后重试）',
    );
    expect(errorMessage(error, en)).toBe(
      'Too many requests. Try again later. Retry in 7s.',
    );
  });

  it.each([
    [
      'invalid_request',
      400,
      '请求内容无效，请检查后重试',
      'The request is invalid. Check your input and try again.',
    ],
    [
      'invalid_host_token',
      403,
      '管理令牌无效',
      'The host token is invalid.',
    ],
    [
      'room_not_found',
      404,
      '房间不存在或已关闭，请确认邀请码',
      'This room does not exist or has been closed. Check the invite code.',
    ],
    [
      'entry_not_found',
      404,
      '条目不存在或已删除',
      'The entry does not exist or has been deleted.',
    ],
    [
      'not_found',
      404,
      '请求的内容不存在',
      'The requested resource was not found.',
    ],
    [
      'method_not_allowed',
      405,
      '请求方法不受支持',
      'This request method is not supported.',
    ],
    [
      'content_too_large',
      413,
      '内容超过大小限制',
      'The content exceeds the allowed size limit.',
    ],
    [
      'unsupported_media_type',
      415,
      '请求格式不受支持',
      'The request format is not supported.',
    ],
    [
      'rate_limited',
      429,
      '请求过于频繁，请稍后重试',
      'Too many requests. Try again later.',
    ],
    [
      'internal_error',
      500,
      '服务器内部错误，请稍后重试',
      'The server encountered an error. Try again later.',
    ],
    [
      'server_busy',
      503,
      '服务器暂时无法处理请求，请稍后重试',
      'The server is temporarily unavailable. Try again later.',
    ],
    [
      'storage_exceeded',
      507,
      '存储空间不足，请稍后重试',
      'Storage is full. Try again later.',
    ],
  ] as const)(
    'localizes documented API error code %s by code instead of server copy',
    (code, status, expectedZh, expectedEn) => {
      const error = new RoomCrateError({
        kind: 'api',
        status,
        code,
        message: '服务端中文提示',
      });

      expect(errorMessage(error, zh)).toBe(expectedZh);
      expect(errorMessage(error, en)).toBe(expectedEn);
    },
  );

  it('preserves a server message for an unknown code', () => {
    const error = new RoomCrateError({
      kind: 'api',
      status: 418,
      code: 'future_error',
      message: '自定义错误文案',
    });

    expect(errorMessage(error, zh)).toBe('自定义错误文案');
    expect(errorMessage(error, en)).toBe('自定义错误文案');
  });

  it('uses a localized generic fallback for unknown codes with empty server copy', () => {
    const error = new RoomCrateError({
      kind: 'api',
      status: 418,
      code: 'future_error',
      message: '   ',
    });

    expect(errorMessage(error, zh)).toBe('请求失败，请稍后手动重试');
    expect(errorMessage(error, en)).toBe('Request failed. Try again manually later.');
  });
});
