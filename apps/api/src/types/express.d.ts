/**
 * Global augmentation for the Express Request object.
 *
 * `requestId` is populated by `RequestIdMiddleware` before any guard,
 * interceptor, or filter runs. All three layers read the same value.
 */
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      requestId?: string;
    }
  }
}

export {};
