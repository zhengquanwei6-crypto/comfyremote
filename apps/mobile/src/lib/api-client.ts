import type { ApiResponse, AuthSessionResponse } from '@comfyremote/shared';

import { API_BASE_URL } from './config';
import { useAuthStore } from './stores/auth-store';

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: unknown;
  readonly requestId: string | null;

  constructor(params: {
    code: string;
    message: string;
    status: number;
    details?: unknown;
    requestId?: string | null;
  }) {
    super(params.message);
    this.name = 'ApiError';
    this.code = params.code;
    this.status = params.status;
    this.details = params.details;
    this.requestId = params.requestId ?? null;
  }
}

export interface ApiRequestInit extends Omit<RequestInit, 'body'> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  /** If true, skip attaching Authorization header (for login/register). */
  anonymous?: boolean;
  /** Internal flag — prevents infinite retry loops. */
  _isRetry?: boolean;
}

function buildUrl(path: string, query?: ApiRequestInit['query']): string {
  const base = API_BASE_URL.replace(/\/+$/, '');
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const url = new URL(`${base}${normalizedPath}`);
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      if (v === undefined || v === null) continue;
      url.searchParams.set(k, String(v));
    }
  }
  return url.toString();
}

// ---------- Token refresh mutex ----------
// Ensures only one refresh is in flight at a time; concurrent 401s all
// wait on the same promise and then retry with the fresh access token.
let refreshPromise: Promise<boolean> | null = null;

async function attemptTokenRefresh(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    const { refreshToken } = useAuthStore.getState();
    if (!refreshToken) return false;
    try {
      const url = buildUrl('/auth/refresh');
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      });
      if (!res.ok) return false;
      const envelope = (await res.json()) as ApiResponse<AuthSessionResponse>;
      if (!envelope.success) return false;
      await useAuthStore.getState().setSession(envelope.data);
      return true;
    } catch {
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

/**
 * Thin fetch wrapper mirroring the Web client. All business endpoints
 * return the `{ success, data | error }` envelope — we unwrap it here
 * and throw a typed `ApiError` on failure so callers can pattern-match
 * on `error.code` / `error.status` without touching the envelope shape.
 *
 * Automatic token refresh: on a 401 with code TOKEN_EXPIRED the client
 * transparently calls POST /auth/refresh, updates the persisted session,
 * and retries the original request exactly once.
 */
export async function apiFetch<T>(
  path: string,
  init: ApiRequestInit = {},
): Promise<T> {
  const { body, query, anonymous, headers, _isRetry, ...rest } = init;
  const token = anonymous ? null : useAuthStore.getState().accessToken;

  const finalHeaders = new Headers(headers);
  if (!finalHeaders.has('Content-Type') && body !== undefined) {
    finalHeaders.set('Content-Type', 'application/json');
  }
  if (token && !anonymous) {
    finalHeaders.set('Authorization', `Bearer ${token}`);
  }

  const url = buildUrl(path, query);
  const res = await fetch(url, {
    ...rest,
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  let envelope: ApiResponse<T> | null = null;
  try {
    envelope = (await res.json()) as ApiResponse<T>;
  } catch {
    if (res.ok) return undefined as T;
    throw new ApiError({
      code: 'NETWORK_ERROR',
      message: `Non-JSON response with status ${res.status}`,
      status: res.status,
      requestId: res.headers.get('x-request-id'),
    });
  }

  if (!envelope) {
    throw new ApiError({
      code: 'NETWORK_ERROR',
      message: 'Empty response',
      status: res.status,
    });
  }

  if (envelope.success) {
    return envelope.data;
  }

  // Automatic refresh: if the access token expired, try to refresh once.
  if (
    res.status === 401 &&
    !anonymous &&
    !_isRetry &&
    (envelope.error.code === 'TOKEN_EXPIRED' || envelope.error.code === 'TOKEN_INVALID')
  ) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      return apiFetch<T>(path, { ...init, _isRetry: true });
    }
    // Refresh failed — fall through to clear session below.
  }

  if (res.status === 401) {
    const { accessToken, clear } = useAuthStore.getState();
    if (accessToken) clear();
  }

  throw new ApiError({
    code: envelope.error.code,
    message: envelope.error.message,
    status: res.status,
    details: envelope.error.details,
    requestId: envelope.requestId ?? null,
  });
}

/**
 * Raw PUT (no envelope) to a presigned S3/MinIO URL. Mirrors the Web
 * helper — used during the two-phase asset upload flow.
 */
export async function putBinary(
  url: string,
  data: Blob | ArrayBuffer | Uint8Array,
  headers: Record<string, string>,
): Promise<void> {
  const res = await fetch(url, {
    method: 'PUT',
    headers,
    body: data as BodyInit,
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`PUT ${url} failed (${res.status}): ${text}`);
  }
}
