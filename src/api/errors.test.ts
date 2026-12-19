import { describe, expect, it } from 'vitest';

import {
  RoomCrateError,
  errorMessage,
  isHostInvalid,
  isRoomUnavailable,
} from './errors';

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
    expect(errorMessage(error)).toBe('房间不存在或已关闭，请确认邀请码');
  });

  it('treats invalid_host_token as a management-only failure', () => {
    const error = new RoomCrateError({
      kind: 'api',
      status: 403,
      code: 'invalid_host_token',
      message: '管理令牌无效',
    });

    expect(isHostInvalid(error)).toBe(true);
    expect(isRoomUnavailable(error)).toBe(false);
    expect(errorMessage(error)).toBe('管理令牌无效');
  });

  it.each([
    {
      error: new RoomCrateError({
        kind: 'network',
        message: 'connection reset',
      }),
      expected: /网络/,
    },
    {
      error: new RoomCrateError({
        kind: 'invalid_response',
        status: 200,
        message: 'body was not valid JSON',
      }),
      expected: /响应/,
    },
  ])('keeps $error.kind failures distinct from room closure', ({ error, expected }) => {
    expect(isRoomUnavailable(error)).toBe(false);
    expect(errorMessage(error)).toMatch(expected);
    expect(errorMessage(error)).not.toBe('房间不存在或已关闭，请确认邀请码');
  });

  it('adds Retry-After seconds to rate-limit messages', () => {
    const error = new RoomCrateError({
      kind: 'api',
      status: 429,
      code: 'rate_limited',
      message: '请求过于频繁，请稍后重试',
      retryAfterSeconds: 7,
    });

    expect(errorMessage(error)).toContain('7 秒');
  });

  it('preserves a server message for an unknown code', () => {
    const error = new RoomCrateError({
      kind: 'api',
      status: 418,
      code: 'future_error',
      message: '自定义错误文案',
    });

    expect(errorMessage(error)).toBe('自定义错误文案');
  });
});
