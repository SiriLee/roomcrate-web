const API_PREFIX = '/api/v1';
const FILE_PATH_PATTERN = /^\/api\/v1\/files\/[A-Za-z0-9_-]+$/;

export interface RuntimeConfig {
  apiOrigin: string | null;
  apiBaseUrl: string;
}

function invalidConfig(reason: string): never {
  throw new Error(`Invalid VITE_ROOMCRATE_API_ORIGIN: ${reason}`);
}

export function readRuntimeConfig(
  rawOrigin: string | undefined = import.meta.env
    .VITE_ROOMCRATE_API_ORIGIN,
): RuntimeConfig {
  const value = (rawOrigin ?? '').trim();
  if (value === '') {
    return {
      apiOrigin: null,
      apiBaseUrl: API_PREFIX,
    };
  }

  if (value.includes('*')) {
    invalidConfig('wildcards are not allowed');
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    invalidConfig('expected an absolute http(s) origin');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    invalidConfig('protocol must be http or https');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    invalidConfig('credentials are not allowed');
  }
  if (parsed.search !== '' || parsed.hash !== '') {
    invalidConfig('query strings and fragments are not allowed');
  }
  if (parsed.pathname !== '/') {
    invalidConfig('path must be empty');
  }

  const apiOrigin = parsed.origin;
  return {
    apiOrigin,
    apiBaseUrl: `${apiOrigin}${API_PREFIX}`,
  };
}

export function buildApiUrl(config: RuntimeConfig, path: string): string {
  if (!path.startsWith('/')) {
    throw new Error('API endpoint path must start with "/"');
  }

  return `${config.apiBaseUrl}${path}`;
}

export function isContractFileUrl(filePath: string): boolean {
  return FILE_PATH_PATTERN.test(filePath);
}

export function resolveFileUrl(
  config: RuntimeConfig,
  filePath: string,
): string {
  if (!isContractFileUrl(filePath)) {
    throw new Error('File URL must be a contract-relative /api/v1/files path');
  }

  return `${config.apiOrigin ?? ''}${filePath}`;
}

export function buildPreviewUrl(
  config: RuntimeConfig,
  inviteCode: string,
  filePath: string,
): string {
  const resolved = resolveFileUrl(config, filePath);
  const baseUrl = config.apiOrigin ?? window.location.origin;
  const url = new URL(resolved, baseUrl);
  url.searchParams.set('code', inviteCode);
  return url.toString();
}
