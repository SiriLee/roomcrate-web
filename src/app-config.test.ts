import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  buildApiUrl,
  buildPreviewUrl,
  readRuntimeConfig,
  resolveFileUrl,
} from './app-config';

describe('readRuntimeConfig', () => {
  beforeEach(() => {
    vi.stubEnv('VITE_ROOMCRATE_API_ORIGIN', '');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults to the same-origin API base when the value is empty', () => {
    expect(readRuntimeConfig('')).toEqual({
      apiOrigin: null,
      apiBaseUrl: '/api/v1',
    });
    expect(readRuntimeConfig('   ')).toEqual({
      apiOrigin: null,
      apiBaseUrl: '/api/v1',
    });
    expect(readRuntimeConfig()).toEqual({
      apiOrigin: null,
      apiBaseUrl: '/api/v1',
    });
  });

  it('normalizes an absolute HTTP(S) origin', () => {
    expect(readRuntimeConfig('http://192.168.1.10:8080/')).toEqual({
      apiOrigin: 'http://192.168.1.10:8080',
      apiBaseUrl: 'http://192.168.1.10:8080/api/v1',
    });
  });

  it('reads VITE_ROOMCRATE_API_ORIGIN when no explicit value is passed', () => {
    vi.stubEnv('VITE_ROOMCRATE_API_ORIGIN', 'http://192.168.1.10:8080/');

    expect(readRuntimeConfig()).toEqual({
      apiOrigin: 'http://192.168.1.10:8080',
      apiBaseUrl: 'http://192.168.1.10:8080/api/v1',
    });
  });

  it.each([
    'http://host.example/api',
    'http://host.example/?query=1',
    'http://host.example/#fragment',
    'http://user:secret@host.example',
    'ftp://host.example',
    '*',
    'http://*.example',
  ])('rejects invalid non-empty origin %s instead of falling back', (value) => {
    expect(() => readRuntimeConfig(value)).toThrow(
      /VITE_ROOMCRATE_API_ORIGIN/,
    );
  });
});

describe('buildApiUrl', () => {
  it('joins endpoint paths to the default base', () => {
    const config = readRuntimeConfig('');

    expect(buildApiUrl(config, '/rooms')).toBe('/api/v1/rooms');
  });

  it('joins endpoint paths to an absolute origin', () => {
    const config = readRuntimeConfig('http://host.example:8080');

    expect(buildApiUrl(config, '/rooms')).toBe(
      'http://host.example:8080/api/v1/rooms',
    );
  });
});

describe('file URLs', () => {
  it('resolves a contract-relative file path on the default and absolute origins', () => {
    expect(
      resolveFileUrl(readRuntimeConfig(''), '/api/v1/files/e_file'),
    ).toBe('/api/v1/files/e_file');
    expect(
      resolveFileUrl(
        readRuntimeConfig('http://host.example:8080'),
        '/api/v1/files/e_file',
      ),
    ).toBe('http://host.example:8080/api/v1/files/e_file');
  });

  it.each([
    'https://evil.example/x',
    '/api/v1/rooms',
    '/api/v1/files/../x',
    '/api/v1/files/',
    '/api/v1/files/e_file?code=K7Q2M9',
  ])('rejects invalid file path %s', (value) => {
    expect(() => resolveFileUrl(readRuntimeConfig(''), value)).toThrow();
    expect(() =>
      buildPreviewUrl(readRuntimeConfig(''), 'K7Q2M9', value),
    ).toThrow();
  });

  it('adds exactly one URL-encoded code parameter to a preview URL', () => {
    const previewUrl = buildPreviewUrl(
      readRuntimeConfig(''),
      'k7/2?',
      '/api/v1/files/e_file',
    );
    const url = new URL(previewUrl);

    expect(url.origin).toBe(window.location.origin);
    expect(url.pathname).toBe('/api/v1/files/e_file');
    expect(url.searchParams.getAll('code')).toEqual(['k7/2?']);
    expect([...url.searchParams.keys()]).toEqual(['code']);
  });

  it('uses the configured origin for an absolute preview URL', () => {
    const previewUrl = buildPreviewUrl(
      readRuntimeConfig('http://192.168.1.10:8080/'),
      'K7Q2M9',
      '/api/v1/files/e_file',
    );

    expect(previewUrl).toBe(
      'http://192.168.1.10:8080/api/v1/files/e_file?code=K7Q2M9',
    );
  });
});
