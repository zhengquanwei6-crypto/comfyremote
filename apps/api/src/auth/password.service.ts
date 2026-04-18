import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { hash, verify } from '@node-rs/argon2';

import type { AppEnv } from '../config/env.schema';

/**
 * Argon2id algorithm id as defined by @node-rs/argon2.
 * Hardcoded to 2 instead of importing the `Algorithm` const enum because
 * TypeScript's `isolatedModules` setting forbids accessing ambient const
 * enums across package boundaries.
 */
const ARGON2ID_ALGORITHM = 2 as const;

@Injectable()
export class PasswordService implements OnModuleInit {
  private readonly logger = new Logger(PasswordService.name);
  private readonly memoryCost: number;
  private readonly timeCost: number;
  private readonly parallelism: number;

  constructor(private readonly config: ConfigService<AppEnv, true>) {
    this.memoryCost = this.config.get('PASSWORD_ARGON2_MEMORY_KIB', { infer: true });
    this.timeCost = this.config.get('PASSWORD_ARGON2_ITERATIONS', { infer: true });
    this.parallelism = this.config.get('PASSWORD_ARGON2_PARALLELISM', { infer: true });
  }

  onModuleInit(): void {
    this.logger.log(
      `argon2id params: memory=${this.memoryCost}KiB iterations=${this.timeCost} parallelism=${this.parallelism}`,
    );
  }

  async hash(plain: string): Promise<string> {
    return hash(plain, {
      algorithm: ARGON2ID_ALGORITHM,
      memoryCost: this.memoryCost,
      timeCost: this.timeCost,
      parallelism: this.parallelism,
    });
  }

  async verify(plain: string, hashed: string): Promise<boolean> {
    try {
      return await verify(hashed, plain);
    } catch (err) {
      this.logger.warn(`password verify failed: ${(err as Error).message}`);
      return false;
    }
  }

  /**
   * Decide whether a stored hash should be recomputed because either the
   * algorithm id or any of the argon2 tuning parameters have changed since
   * the hash was produced.
   *
   * The hash string format is:
   *   `$argon2id$v=19$m=<memoryCost>,t=<timeCost>,p=<parallelism>$<salt>$<hash>`
   *
   * @node-rs/argon2 does not expose a `needsRehash` helper, so we parse the
   * PHC-formatted hash string ourselves. If parsing fails for any reason we
   * conservatively return `true` to force a rehash.
   */
  needsRehash(hashed: string): boolean {
    try {
      if (!hashed.startsWith('$argon2id$')) return true;
      const params = hashed.split('$')[3] ?? '';
      const parts = Object.fromEntries(
        params
          .split(',')
          .map((p) => p.split('='))
          .filter((kv): kv is [string, string] => kv.length === 2),
      );
      const m = Number(parts.m);
      const t = Number(parts.t);
      const p = Number(parts.p);
      if (!Number.isFinite(m) || !Number.isFinite(t) || !Number.isFinite(p)) return true;
      return m !== this.memoryCost || t !== this.timeCost || p !== this.parallelism;
    } catch {
      return true;
    }
  }
}
