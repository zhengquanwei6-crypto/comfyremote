import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  type NestInterceptor,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { map, type Observable } from 'rxjs';

import type { ApiSuccess } from '@comfyremote/shared';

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

@Injectable()
export class ResponseInterceptor<T>
  implements NestInterceptor<T, ApiSuccess<T>>
{
  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ApiSuccess<T>> {
    const http = context.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();

    const requestId = resolveRequestId(req);
    req.requestId = requestId;
    res.setHeader(HEADER, requestId);

    return next.handle().pipe(
      map<T, ApiSuccess<T>>((data) => ({
        success: true,
        data,
        error: null,
        requestId,
      })),
    );
  }
}
