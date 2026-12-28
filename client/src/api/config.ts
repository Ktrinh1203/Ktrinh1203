/**
 * Canonical API base URL resolution and URL builder for PBL4_Web / NeuroLink client.
 * Supports relative `/api` (default for same-origin Vite proxy / Express static hosting)
 * and explicit `http://` or `https://` backend origins via `VITE_API_BASE_URL`.
 */

export type ApiQueryParams = Record<string, string | number | boolean | undefined | null>;

const DEFAULT_API_BASE = '/api';

function readViteApiBaseUrl(): string | undefined {
  try {
    const meta = import.meta as { env?: { VITE_API_BASE_URL?: unknown } };
    const value = meta?.env?.VITE_API_BASE_URL;
    return typeof value === 'string' ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Resolves and validates an API base URL from raw environment config.
 * - Empty/unset -> `/api`
 * - Strips trailing slashes
 * - Rejects protocol-relative (`//...`) and unsafe schemes (`javascript:`, `ws:`, `wss:`, `data:`, etc.)
 * - Appends `/api` to bare `http(s)://` origins without ever doubling `/api/api`
 */
export function resolveApiBaseUrl(raw?: string | null): string {
  if (typeof raw !== 'string') return DEFAULT_API_BASE;
  const trimmed = raw.trim();
  if (!trimmed) return DEFAULT_API_BASE;

  if (/[\s\u0000-\u001F]/.test(trimmed)) {
    throw new Error('Invalid VITE_API_BASE_URL: whitespace or control characters are not allowed.');
  }

  const stripped = trimmed.replace(/\/+$/, '');
  if (!stripped) return DEFAULT_API_BASE;

  if (stripped.startsWith('//')) {
    throw new Error('Invalid VITE_API_BASE_URL: protocol-relative URLs are not allowed.');
  }

  if (stripped.startsWith('/')) {
    if (stripped === '/api/api' || stripped.endsWith('/api/api')) {
      return stripped.replace(/\/api\/api$/, '/api');
    }
    return stripped;
  }

  let parsed: URL;
  try {
    parsed = new URL(stripped);
  } catch {
    throw new Error(`Invalid VITE_API_BASE_URL: "${trimmed}" is not a valid relative path or HTTP(S) URL.`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Invalid VITE_API_BASE_URL scheme "${parsed.protocol}": only http: and https: are supported.`);
  }

  let pathname = parsed.pathname.replace(/\/+$/, '');
  if (pathname === '' || pathname === '/') {
    pathname = '/api';
  } else if (pathname.endsWith('/api/api')) {
    pathname = pathname.slice(0, -4);
  } else if (!pathname.endsWith('/api')) {
    pathname = `${pathname}/api`;
  }

  return `${parsed.origin}${pathname}`;
}

/** Returns the active canonical API base URL from `import.meta.env.VITE_API_BASE_URL`. */
export function getApiBaseUrl(): string {
  return resolveApiBaseUrl(readViteApiBaseUrl());
}

/**
 * Builds a canonical API URL for REST endpoints, file download links, and SSE streams.
 * Works identically in browser and Node/Vitest without depending on `window.location`.
 */
export function buildApiUrl(
  path: string,
  query?: ApiQueryParams,
  baseOverride?: string | null,
): string {
  const base = resolveApiBaseUrl(baseOverride !== undefined ? baseOverride : readViteApiBaseUrl());
  const normalizedInput = path.trim();
  const withLeadingSlash = normalizedInput.startsWith('/') ? normalizedInput : `/${normalizedInput}`;

  let cleanPath = withLeadingSlash;
  if (base.endsWith('/api')) {
    if (cleanPath === '/api') {
      cleanPath = '';
    } else if (cleanPath.startsWith('/api/')) {
      cleanPath = cleanPath.slice(4);
    }
  }

  const fullPath = `${base}${cleanPath}`;
  if (!query) return fullPath;

  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && value !== '') {
      searchParams.set(key, String(value));
    }
  }

  const qs = searchParams.toString();
  return qs ? `${fullPath}?${qs}` : fullPath;
}
