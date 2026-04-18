/**
 * Unified HTTP response envelope. Every API response — success or failure —
 * is wrapped in this shape by the backend ResponseInterceptor / HttpExceptionFilter.
 */

export interface ApiSuccess<T> {
  success: true;
  data: T;
  error: null;
  requestId: string;
}

export interface ApiErrorPayload {
  code: string;
  message: string;
  details?: unknown;
}

export interface ApiError {
  success: false;
  data: null;
  error: ApiErrorPayload;
  requestId: string;
}

export type ApiResponse<T> = ApiSuccess<T> | ApiError;

export function isApiSuccess<T>(r: ApiResponse<T>): r is ApiSuccess<T> {
  return r.success === true;
}

export function isApiError<T>(r: ApiResponse<T>): r is ApiError {
  return r.success === false;
}
