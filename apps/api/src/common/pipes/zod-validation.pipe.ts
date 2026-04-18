import { Injectable, type PipeTransform } from '@nestjs/common';
import { ZodError, type ZodSchema } from 'zod';

/**
 * ZodValidationPipe — parse & validate request bodies/queries using a zod schema.
 *
 * Throws ZodError on failure; HttpExceptionFilter picks it up and maps to a
 * 400 VALIDATION_ERROR envelope with per-field issue paths.
 */
@Injectable()
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodSchema<T>) {}

  transform(value: unknown): T {
    const parsed = this.schema.safeParse(value);
    if (!parsed.success) {
      throw parsed.error;
    }
    return parsed.data;
  }

  static for<T>(schema: ZodSchema<T>): ZodValidationPipe<T> {
    return new ZodValidationPipe(schema);
  }
}

export function zodPipe<T>(schema: ZodSchema<T>): ZodValidationPipe<T> {
  return new ZodValidationPipe(schema);
}

export { ZodError };
