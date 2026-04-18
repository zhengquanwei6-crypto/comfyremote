import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';

import {
  ERROR_CODES,
  type ApiError,
  type ApiErrorPayload,
} from '@comfyremote/shared';

const HEADER = 'x-request-id';

function resolveRequestId(req: Request): string {
  if (typeof req.requestId === 'string' && req.requestId.length > 0) {
    return req.requestId;
  }
  const h = req.headers[HEADER];
  if (typeof h === 'string' && h.length > 0) return h;
  if (Array.isArray(h) && typeof h[0] === 'string' && h[0].length > 0) return h[0];
  return randomUUID();
}

function codeFromStatus(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
      return ERROR_CODES.BAD_REQUEST;
    case HttpStatus.UNAUTHORIZED:
      return ERROR_CODES.UNAUTHORIZED;
    case HttpStatus.FORBIDDEN:
      return ERROR_CODES.FORBIDDEN;
    case HttpStatus.NOT_FOUND:
      return ERROR_CODES.NOT_FOUND;
    case HttpStatus.CONFLICT:
      return ERROR_CODES.CONFLICT;
    case HttpStatus.TOO_MANY_REQUESTS:
      return ERROR_CODES.RATE_LIMITED;
    default:
      return status >= 500 ? ERROR_CODES.INTERNAL_ERROR : ERROR_CODES.BAD_REQUEST;
  }
}

@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const requestId = resolveRequestId(req);
    req.requestId = requestId;
    res.setHeader(HEADER, requestId);

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let payload: ApiErrorPayload;

    if (exception instanceof ZodError) {
      status = HttpStatus.BAD_REQUEST;
      payload = {
        code: ERROR_CODES.VALIDATION_ERROR,
        message: 'Request validation failed.',
        details: {
          issues: exception.issues.map((i) => ({
            path: i.path.map((p) => String(p)).join('.'),
            code: i.code,
            message: i.message,
          })),
        },
      };
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      const resp = exception.getResponse();
      const defaultMsg = exception.message;
      if (typeof resp === 'string') {
        payload = { code: codeFromStatus(status), message: resp };
      } else if (resp && typeof resp === 'object') {
        const r = resp as { message?: unknown; code?: unknown; details?: unknown };
        const message =
          typeof r.message === 'string'
            ? r.message
            : Array.isArray(r.message)
              ? (r.message as unknown[]).join('; ')
              : defaultMsg;
        payload = {
          code: typeof r.code === 'string' ? r.code : codeFromStatus(status),
          message,
          ...(r.details !== undefined ? { details: r.details } : {}),
        };
      } else {
        payload = { code: codeFromStatus(status), message: defaultMsg };
      }
    } else {
      status = HttpStatus.INTERNAL_SERVER_ERROR;
      const err = exception as Error;
      this.logger.error(
        `unhandled exception requestId=${requestId} path=${req.method} ${req.originalUrl}: ${err?.message ?? exception}`,
        err?.stack,
      );
      payload = {
        code: ERROR_CODES.INTERNAL_ERROR,
        message: 'Internal server error.',
      };
    }

    const body: ApiError = {
      success: false,
      data: null,
      error: payload,
      requestId,
    };

    res.status(status).json(body);
  }
}
