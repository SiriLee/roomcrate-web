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

  it('localizes all documented API error codes by code instead of server copy', () => {
    const error = new RoomCrateError({
      kind: 'api',
      status: 413,
      code: 'content_too_large',
      message: '服务端中文提示',
    });

    expect(errorMessage(error, zh)).toBe('内容超过大小限制');
    expect(errorMessage(error, en)).toBe(
      'The content exceeds the allowed size limit.',
    );
  });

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
